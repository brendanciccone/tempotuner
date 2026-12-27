import { useState, useEffect, useRef } from "react"
import { BeatIndicator } from "@/components/beat-indicator"
import { Button } from "@/components/ui/button"
import { Fault } from "@/components/ui/fault"
import { Knob } from "@/components/ui/knob"
import { Section } from "@/components/ui/section"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Sign } from "@/components/ui/sign"
import { cn } from "@/lib/utils"
import { resumeAudioContext } from "@/utils/audio-context"
import {
  accentForBeat,
  beatPaintDelayMs,
  clampMetronomeBpm,
  clickVoiceForAccent,
  MAX_METRONOME_BPM,
  MIN_METRONOME_BPM,
  missedBeats,
  parseTimeSignature,
} from "@/utils/metronome-timing"

interface MetronomeProps {
  /** The tempo on the panel. Can sit outside the playable range (tap tempo). */
  bpm: number
  onBpmChange: (bpm: number) => void
  onStateChange?: (isPlaying: boolean, currentBeat: number) => void
}

/**
 * No beat is sounding. The first click of a run is scheduled 100ms out, so
 * between pressing start and that click there is genuinely nothing to light —
 * reporting beat 0 there lit the downbeat cell ahead of its own click, which is
 * the exact lead the scheduled paint below exists to remove.
 */
const NO_BEAT = -1

/** Delay from pressing start to the first click, in seconds. */
const START_DELAY_S = 0.1

/**
 * How far ahead of the AudioContext clock clicks are scheduled, in seconds.
 * In the foreground 100ms keeps tempo changes feeling immediate. A hidden tab
 * can have its timers throttled to about once a second, which would leave
 * holes in a 100ms queue, so while hidden the queue is deep enough to bridge
 * the gap. Clicks are sample-accurate either way; only how far ahead of time
 * they are committed changes.
 */
const SCHEDULE_AHEAD_S = 0.1
const HIDDEN_SCHEDULE_AHEAD_S = 1.5
const SCHEDULER_INTERVAL_MS = 15

const AUDIO_UNAVAILABLE_MESSAGE = "Audio output is not available in this browser."
const AUDIO_START_FAILED_MESSAGE = "Couldn't start audio. Tap the metronome again to retry."

/**
 * Web Audio raises InvalidStateError for the routine "this node or context is
 * already in the state you are asking for" cases — stopping an oscillator that
 * was scheduled but never started, closing a context that is already closed.
 * Teardown hits both by design. Every other DOMException is a real failure and
 * must not be swallowed with them.
 */
const isAlreadyInTargetState = (err: unknown): boolean =>
  err instanceof DOMException && err.name === "InvalidStateError"

// Audio Session API (Safari 16.4+), not yet in TypeScript's DOM typings.
// https://developer.mozilla.org/docs/Web/API/AudioSession
type AudioSessionType = "auto" | "playback" | "transient" | "transient-solo" | "ambient" | "play-and-record"
declare global {
  interface Navigator {
    audioSession?: { type: AudioSessionType }
  }
}

/**
 * Safari maps Web Audio to the system's "ambient" category, which the iPhone's
 * ring/silent switch mutes — so with the phone on silent the metronome ran
 * with no sound at all. Declaring "playback" while it runs is how a page tells
 * WebKit this is media rather than an incidental sound effect. Like any media
 * app, that pauses other audio on the device while the click is running; the
 * session goes back to "auto" on stop. Other browsers lack the API and are
 * unaffected.
 */
const setAudioSessionType = (type: AudioSessionType): void => {
  if (typeof navigator === "undefined" || !navigator.audioSession) return
  navigator.audioSession.type = type
}

const TIME_SIGNATURE_GROUPS = [
  { label: "Common", signatures: ["2/4", "3/4", "4/4"] },
  { label: "Compound", signatures: ["6/8", "9/8", "12/8"] },
  { label: "Other", signatures: ["5/4", "7/8"] },
] as const

const TEMPO_MARKS = [40, 80, 120, 160, 200, 240] as const

const DEFAULT_TIME_SIGNATURE = "4/4"

export function Metronome({ bpm: displayBpm, onBpmChange, onStateChange }: MetronomeProps) {
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentBeat, setCurrentBeat] = useState(NO_BEAT)
  const [timeSignature, setTimeSignature] = useState(DEFAULT_TIME_SIGNATURE)
  const [isNotesExpanded, setIsNotesExpanded] = useState(false)
  const [audioError, setAudioError] = useState<string | null>(null)

  // Derived, not stored: tap tempo can report any BPM, the click plays the
  // nearest one in range, and the delay table below keeps the exact reading.
  const bpm = clampMetronomeBpm(displayBpm)
  const { beatsPerMeasure, isCompoundMeter } = parseTimeSignature(timeSignature)

  // Refs for audio processing. One AudioContext for the component's lifetime:
  // it is created on the first start (inside the click, where browsers allow
  // audio to begin), suspended on stop and resumed on the next start.
  const audioContextRef = useRef<AudioContext | null>(null)
  const nextNoteTimeRef = useRef<number>(0)
  const timerIDRef = useRef<number | null>(null)
  const beatCountRef = useRef<number>(0)
  const bpmRef = useRef<number>(bpm)
  const beatsPerMeasureRef = useRef<number>(beatsPerMeasure)
  const oscillatorsRef = useRef<{ osc: OscillatorNode; gain: GainNode }[]>([])
  const isPlayingRef = useRef<boolean>(false)
  // Counts the starts, so a wait that began in one run cannot stop the next.
  const runRef = useRef<number>(0)
  // The scheduler runs from a setTimeout chain started at toggle time, so every
  // value it reads has to come from a ref: the state it captured belongs to the
  // render that started it. Compound accents were the one that got missed —
  // switching 4/4 to 6/8 mid-run kept clicking flat until you stopped.
  const isCompoundMeterRef = useRef<boolean>(isCompoundMeter)
  // Beat paints are queued ahead of time, so they have to be cancellable: a
  // paint left over from a stopped metronome would light a cell on a panel that
  // is no longer running.
  const beatPaintTimeoutsRef = useRef<number[]>([])

  // Declared above the unmount effect that calls it: as a `const` arrow it is
  // in the temporal dead zone until this point, so an effect defined earlier
  // would capture only the first render's binding.
  const cleanupOscillators = () => {
    oscillatorsRef.current.forEach(({ osc, gain }) => {
      try {
        osc.stop()
        osc.disconnect()
        gain.disconnect()
      } catch (err) {
        if (!isAlreadyInTargetState(err)) throw err
      }
    })
    oscillatorsRef.current = []
  }

  const cancelPendingBeatPaints = () => {
    beatPaintTimeoutsRef.current.forEach((id) => window.clearTimeout(id))
    beatPaintTimeoutsRef.current = []
  }

  const cancelScheduler = () => {
    if (timerIDRef.current !== null) {
      window.clearTimeout(timerIDRef.current)
      timerIDRef.current = null
    }
  }

  useEffect(() => {
    return () => {
      cancelScheduler()
      cancelPendingBeatPaints()
      cleanupOscillators()
      if (isPlayingRef.current) setAudioSessionType("auto")

      const context = audioContextRef.current
      audioContextRef.current = null
      // close() rejects asynchronously; an already-closed context is the
      // expected case, anything else means the context is leaking.
      context?.close().catch((err: unknown) => {
        if (!isAlreadyInTargetState(err)) {
          console.error("Failed to close the metronome AudioContext:", err)
        }
      })
    }
  }, [])

  // The tempo arrives as a prop, so the running scheduler picks it up through
  // its ref on the next pass rather than from the render that started it.
  useEffect(() => {
    bpmRef.current = bpm
  }, [bpm])

  // Notify parent component of state changes
  useEffect(() => {
    if (onStateChange) {
      // Only report a beat while running; a stopped metronome reports NO_BEAT
      // so parents do not hold a stale beat lit.
      onStateChange(isPlaying, isPlaying ? currentBeat : NO_BEAT)
    }
  }, [isPlaying, currentBeat, onStateChange])

  const getOrCreateAudioContext = (): AudioContext | null => {
    if (audioContextRef.current) return audioContextRef.current

    const AudioContextClass = window.AudioContext || window.webkitAudioContext
    if (!AudioContextClass) return null

    // Throws when the platform cannot open an output device; the caller
    // reports that to the user.
    const context = new AudioContextClass({ latencyHint: "interactive" })
    context.onstatechange = recoverAudio
    audioContextRef.current = context
    return context
  }

  // Play a metronome click with nicer waveforms
  const playClick = (audioContext: AudioContext, time: number) => {
    // Get current beat count before incrementing
    const currentBeatInMeasure = beatCountRef.current

    // One accent map, shared with the beat indicator, so what the panel shows
    // and what the speaker plays cannot disagree.
    const voice = clickVoiceForAccent(
      accentForBeat(currentBeatInMeasure, isCompoundMeterRef.current),
    )

    const osc = audioContext.createOscillator()
    const gainNode = audioContext.createGain()

    osc.type = voice.type
    osc.frequency.value = voice.frequency

    // Set envelope
    gainNode.gain.value = 0
    gainNode.gain.setValueAtTime(0, time)
    gainNode.gain.linearRampToValueAtTime(voice.gain, time + 0.005)
    gainNode.gain.linearRampToValueAtTime(0.0001, time + 0.1)

    osc.connect(gainNode)
    gainNode.connect(audioContext.destination)

    osc.start(time)
    osc.stop(time + 0.1)

    // Tracked so a stop can silence clicks that are scheduled but not yet
    // played; released once this one has finished.
    const entry = { osc, gain: gainNode }
    oscillatorsRef.current.push(entry)
    osc.onended = () => {
      oscillatorsRef.current = oscillatorsRef.current.filter((item) => item !== entry)
      gainNode.disconnect()
    }

    // Light the beat when it SOUNDS, not when it is scheduled. The scheduler
    // runs ahead of the clock, so painting here would put the display ahead of
    // the click by up to 40% of a beat at 240 BPM.
    const paintId = window.setTimeout(() => {
      beatPaintTimeoutsRef.current = beatPaintTimeoutsRef.current.filter((id) => id !== paintId)
      if (isPlayingRef.current) {
        setCurrentBeat(currentBeatInMeasure)
      }
    }, beatPaintDelayMs(time, audioContext.currentTime))
    beatPaintTimeoutsRef.current.push(paintId)

    // Update beat count AFTER scheduling the sound
    beatCountRef.current = (currentBeatInMeasure + 1) % beatsPerMeasureRef.current
  }

  // Schedule every click that falls inside the lookahead window, then re-arm.
  const scheduler = () => {
    const audioContext = audioContextRef.current
    if (!audioContext || !isPlayingRef.current) return

    const scheduleAhead = document.hidden ? HIDDEN_SCHEDULE_AHEAD_S : SCHEDULE_AHEAD_S
    const horizon = audioContext.currentTime + scheduleAhead
    const secondsPerBeat = 60.0 / bpmRef.current

    const missed = missedBeats(nextNoteTimeRef.current, audioContext.currentTime, secondsPerBeat)
    nextNoteTimeRef.current += missed * secondsPerBeat
    beatCountRef.current = (beatCountRef.current + missed) % beatsPerMeasureRef.current

    while (nextNoteTimeRef.current < horizon) {
      playClick(audioContext, nextNoteTimeRef.current)
      nextNoteTimeRef.current += secondsPerBeat
    }

    timerIDRef.current = window.setTimeout(scheduler, SCHEDULER_INTERVAL_MS)
  }

  const stopMetronome = () => {
    cancelScheduler()
    cancelPendingBeatPaints()
    cleanupOscillators()

    setIsPlaying(false)
    isPlayingRef.current = false
    beatCountRef.current = 0
    setCurrentBeat(NO_BEAT)
    setAudioSessionType("auto")

    // A running context keeps the audio device open and rendering silence,
    // which costs battery on a phone; park it until the next start.
    audioContextRef.current?.suspend().catch((err: unknown) => {
      if (!isAlreadyInTargetState(err)) {
        console.error("Failed to suspend the metronome AudioContext:", err)
      }
    })
  }

  // Something other than the stop button parked the audio: on iOS a phone
  // call, Siri or the lock screen does. Resume it, and if the browser refuses,
  // stop, so the panel never shows a running metronome over silence.
  const recoverAudio = () => {
    const context = audioContextRef.current
    if (!context || !isPlayingRef.current || document.hidden || context.state === "running") return

    const run = runRef.current
    void resumeAudioContext(context).then((running) => {
      // Checked again: a stop, a restart or a hidden page can land during the wait.
      if (running || run !== runRef.current || !isPlayingRef.current || document.hidden) return
      stopMetronome()
      setAudioError(AUDIO_START_FAILED_MESSAGE)
    })
  }

  // recoverAudio waits for the page to be visible, so returning to it is the
  // other moment to try.
  useEffect(() => {
    document.addEventListener("visibilitychange", recoverAudio)
    return () => document.removeEventListener("visibilitychange", recoverAudio)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- it reads only refs, so the first render's copy serves
  }, [])

  const startMetronome = () => {
    let audioContext: AudioContext | null
    try {
      audioContext = getOrCreateAudioContext()
    } catch (err) {
      console.error("Failed to create the metronome AudioContext:", err)
      setAudioError(AUDIO_UNAVAILABLE_MESSAGE)
      return
    }
    if (!audioContext) {
      setAudioError(AUDIO_UNAVAILABLE_MESSAGE)
      return
    }
    setAudioError(null)
    const run = ++runRef.current

    setAudioSessionType("playback")

    // resume() has to be called synchronously inside the click: Safari only
    // lets audio start from within a user gesture, and an await before this
    // line would already be outside it. It is called unconditionally: Firefox
    // and Safari keep reporting "running" until a stop's suspend() lands, so a
    // quick stop-then-start that trusted `state` skipped the resume and was
    // then frozen by that suspend. On a running context resume() is a no-op,
    // and it queues behind any suspend still in flight.
    audioContext.resume().catch((err: unknown) => {
      console.error("Failed to resume the metronome AudioContext:", err)
      if (run !== runRef.current) return
      if (isPlayingRef.current) stopMetronome()
      setAudioError(AUDIO_START_FAILED_MESSAGE)
    })

    // NO_BEAT rather than 0: the first click is START_DELAY_S out and its own
    // paint lights the downbeat when it sounds. A suspended context's clock
    // is frozen until resume() lands, so the delay is measured from wherever
    // the clock restarts.
    beatCountRef.current = 0
    setCurrentBeat(NO_BEAT)
    nextNoteTimeRef.current = audioContext.currentTime + START_DELAY_S

    setIsPlaying(true)
    isPlayingRef.current = true

    cancelScheduler()
    scheduler()
  }

  const handleToggleMetronome = () => {
    if (isPlaying) {
      stopMetronome()
    } else {
      startMetronome()
    }
  }

  const handleTimeSignatureChange = (signature: string) => {
    const next = parseTimeSignature(signature)
    setTimeSignature(signature)
    beatsPerMeasureRef.current = next.beatsPerMeasure
    isCompoundMeterRef.current = next.isCompoundMeter

    // A new meter starts on its downbeat. Clicks already committed to the
    // audio clock still play out; only their paints are dropped, because the
    // cell they would light belongs to the old measure.
    if (isPlayingRef.current) {
      cancelPendingBeatPaints()
      beatCountRef.current = 0
      setCurrentBeat(NO_BEAT)
    }
  }

  const adjustBpm = (amount: number) => {
    onBpmChange(clampMetronomeBpm(bpm + amount))
  }

  const handleNotesToggle = () => {
    setIsNotesExpanded((expanded) => !expanded)
  }

  // Calculate note durations based on current BPM
  const calculateNoteDurations = () => {
    // Base duration for a quarter note in milliseconds
    // Use displayBpm, the exact tap tempo, which can fall outside the playable
    // range. Each time is rounded once, at the end.
    const quarterNote = 60000 / displayBpm

    return [
      { name: "Whole note", beats: 4 },
      { name: "Dotted half", beats: 3 },
      { name: "Half note", beats: 2 },
      { name: "Dotted quarter", beats: 1.5 },
      { name: "Quarter note", beats: 1 },
      { name: "Dotted eighth", beats: 0.75 },
      { name: "Triplet quarter", beats: 2 / 3 },
      { name: "Eighth note", beats: 1 / 2 },
      { name: "Triplet eighth", beats: 1 / 3 },
      { name: "Sixteenth note", beats: 1 / 4 },
      { name: "32nd note", beats: 1 / 8 },
    ].map(({ name, beats }) => ({ name, duration: Math.round(quarterNote * beats) }))
  }

  const noteDurations = calculateNoteDurations()

  return (
    <>
      <Section title="Metronome" tone="blue">
        <div className="flex flex-col gap-4">
          {/* The dial carries its own margin, so it sits closer than the gap. */}
          <div className="-mt-2 -mb-4 flex items-center justify-between">
            <Button size="icon" onClick={() => adjustBpm(-1)}>
              <Sign of="minus" />
              <span className="sr-only">Decrease tempo</span>
            </Button>
            <Knob
              value={bpm}
              min={MIN_METRONOME_BPM}
              max={MAX_METRONOME_BPM}
              onValueChange={onBpmChange}
              marks={TEMPO_MARKS}
              tickStep={10}
              aria-label="Tempo in beats per minute"
            />
            <Button size="icon" onClick={() => adjustBpm(1)}>
              <Sign of="plus" />
              <span className="sr-only">Increase tempo</span>
            </Button>
          </div>

          <BeatIndicator
            beatsPerMeasure={beatsPerMeasure}
            currentBeat={currentBeat}
            isPlaying={isPlaying}
            isCompoundMeter={isCompoundMeter}
          />

          {/* On the grid of the step keys above, gap included: start takes three
              quarters of the row and the meter one. */}
          <div className={cn("flex", beatsPerMeasure > 9 ? "gap-1" : "gap-1.5")}>
            {/* The label stays put, as on a drum machine: the lamp and
                aria-pressed carry the state. */}
            <Button
              variant="dark"
              onClick={handleToggleMetronome}
              aria-pressed={isPlaying}
              className={cn("flex-1", isPlaying && "key-down")}
            >
              <span className="lamp" data-lit={isPlaying} aria-hidden="true" />
              <span>
                Start / Stop<span className="sr-only"> metronome</span>
              </span>
            </Button>

            <Select value={timeSignature} onValueChange={handleTimeSignatureChange}>
              <SelectTrigger
                className={cn(
                  "shrink-0 px-2.5 narrow:w-20",
                  beatsPerMeasure > 9 ? "w-[calc((100%-0.75rem)/4)]" : "w-[calc((100%-1.125rem)/4)]",
                )}
                aria-label="Time signature"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIME_SIGNATURE_GROUPS.map(({ label, signatures }) => (
                  <SelectGroup key={label}>
                    <SelectLabel>{label}</SelectLabel>
                    {signatures.map((signature) => (
                      <SelectItem key={signature} value={signature}>
                        {signature}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>

          {audioError && <Fault>{audioError}</Fault>}
        </div>
      </Section>

      <section className="split:col-span-2">
        {/* The heading wraps the button, not the other way round: a <button>
            only accepts phrasing content, so an <h2> inside it is invalid and
            loses its heading semantics. */}
        <h2>
          <button
            type="button"
            onClick={handleNotesToggle}
            aria-expanded={isNotesExpanded}
            aria-controls="delay-reverb-table"
            className="key flex h-11 w-full cursor-pointer items-center justify-between gap-3 pr-2.5 pl-4 text-left text-base font-semibold"
          >
            Delay and reverb calculator
            <svg
              viewBox="0 0 10 6"
              aria-hidden="true"
              className={cn("w-2.5 shrink-0 fill-current", isNotesExpanded && "[transform:rotate(180deg)]")}
            >
              <path d="M0 0h10L5 6z" />
            </svg>
          </button>
        </h2>

        <div id="delay-reverb-table" hidden={!isNotesExpanded} className="pt-4">
          {/* Side by side on the columns above, and one list on a phone. */}
          <div className="grid split:grid-cols-2 split:gap-x-6">
            {[noteDurations.slice(0, 6), noteDurations.slice(6)].map((rows, index) => (
              <table key={index} className="w-full border-collapse self-start text-base">
                {/* As one list, only the first heading shows. The second is still
                    there for screen readers, which meet two tables. */}
                <thead>
                  <tr className={cn("border-print text-left font-semibold", index > 0 ? "split:border-b-2" : "border-b-2")}>
                    {["Note", "Duration"].map((heading) => (
                      <th key={heading} className={cn("last:text-right", index > 0 ? "p-0 split:py-1" : "py-1")}>
                        <span className={cn(index > 0 && "sr-only split:not-sr-only")}>{heading}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((note) => (
                    <tr key={note.name} className="border-b border-plate-shade">
                      <td className="py-1.5 pr-2">{note.name}</td>
                      <td className="py-1.5 text-right font-semibold tabular-nums">{note.duration} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
          <p className="mt-3 text-print-soft">
            Times are for the current tempo, {displayBpm} BPM.
            {(displayBpm > MAX_METRONOME_BPM || displayBpm < MIN_METRONOME_BPM) &&
              ` The metronome itself plays ${MIN_METRONOME_BPM} to ${MAX_METRONOME_BPM} BPM.`}
          </p>
        </div>
      </section>
    </>
  )
}

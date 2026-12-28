import { useState, useEffect, useRef } from "react"
import { BeatIndicator } from "@/components/beat-indicator"
import { BeatNotes } from "@/components/ui/beat-notes"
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
import { useSetting } from "@/hooks/use-setting"
import { useWakeLock } from "@/hooks/use-wake-lock"
import { resumeAudioContext } from "@/utils/audio-context"
import { setAudioSessionType } from "@/utils/audio-session"
import {
  accentForBeat,
  advanceClicks,
  beatPaintDelayMs,
  clampMetronomeBpm,
  CLICKS_PER_BEAT,
  clickVoiceForAccent,
  MAX_METRONOME_BPM,
  MIN_METRONOME_BPM,
  missedClicks,
  parseTimeSignature,
  SUBDIVISION_VOICE,
  TIME_SIGNATURE_GROUPS,
  type ClickPosition,
  type ClicksPerBeat,
  type ClickVoice,
  type TimeSignature,
} from "@/utils/metronome-timing"

interface MetronomeProps {
  /** The tempo on the panel. Can sit outside the playable range (tap tempo). */
  bpm: number
  onBpmChange: (bpm: number) => void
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

/** How long a click sounds, in seconds. At 240 BPM in fours they are 62ms apart. */
const BEAT_CLICK_S = 0.1
const SUBDIVISION_CLICK_S = 0.04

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

const clicksPerBeatName = (clicks: ClicksPerBeat) => (clicks === 1 ? "1 click per beat" : `${clicks} clicks per beat`)

const TEMPO_MARKS = [40, 80, 120, 160, 200, 240] as const

export function Metronome({ bpm: displayBpm, onBpmChange }: MetronomeProps) {
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentBeat, setCurrentBeat] = useState(NO_BEAT)
  const [timeSignature, setTimeSignature] = useSetting("timeSignature")
  const [clicksPerBeat, setClicksPerBeat] = useSetting("clicksPerBeat")
  const [isNotesExpanded, setIsNotesExpanded] = useState(false)
  const [audioError, setAudioError] = useState<string | null>(null)

  // Derived, not stored: tap tempo can report any BPM, the click plays the
  // nearest one in range, and the delay table below keeps the exact reading.
  const bpm = clampMetronomeBpm(displayBpm)
  const { beatsPerMeasure, isCompoundMeter } = parseTimeSignature(timeSignature)
  const isEighthBeat = timeSignature.endsWith("/8")

  useWakeLock(isPlaying)

  // Refs for audio processing. One AudioContext for the component's lifetime:
  // it is created on the first start (inside the click, where browsers allow
  // audio to begin), suspended on stop and resumed on the next start.
  const audioContextRef = useRef<AudioContext | null>(null)
  const nextNoteTimeRef = useRef<number>(0)
  const timerIDRef = useRef<number | null>(null)
  const positionRef = useRef<ClickPosition>({ beat: 0, click: 0 })
  const bpmRef = useRef<number>(bpm)
  const beatsPerMeasureRef = useRef<number>(beatsPerMeasure)
  const clicksPerBeatRef = useRef(clicksPerBeat)
  // What the beat being played is split into. A new choice waits for the next
  // beat, so the change never lands a click off the grid.
  const clicksInBeatRef = useRef(clicksPerBeat)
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

  // Settings are read after the first render, so these follow the same way.
  useEffect(() => {
    clicksPerBeatRef.current = clicksPerBeat
  }, [clicksPerBeat])

  useEffect(() => {
    const meter = parseTimeSignature(timeSignature)
    beatsPerMeasureRef.current = meter.beatsPerMeasure
    isCompoundMeterRef.current = meter.isCompoundMeter
  }, [timeSignature])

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

  const playVoice = (audioContext: AudioContext, voice: ClickVoice, time: number, length: number) => {
    const osc = audioContext.createOscillator()
    const gainNode = audioContext.createGain()

    osc.type = voice.type
    osc.frequency.value = voice.frequency

    // Set envelope
    gainNode.gain.value = 0
    gainNode.gain.setValueAtTime(0, time)
    gainNode.gain.linearRampToValueAtTime(voice.gain, time + 0.005)
    gainNode.gain.linearRampToValueAtTime(0.0001, time + length)

    osc.connect(gainNode)
    gainNode.connect(audioContext.destination)

    osc.start(time)
    osc.stop(time + length)

    // Tracked so a stop can silence clicks that are scheduled but not yet
    // played; released once this one has finished.
    const entry = { osc, gain: gainNode }
    oscillatorsRef.current.push(entry)
    osc.onended = () => {
      oscillatorsRef.current = oscillatorsRef.current.filter((item) => item !== entry)
      gainNode.disconnect()
    }
  }

  const playBeat = (audioContext: AudioContext, beat: number, time: number) => {
    // One accent map, shared with the beat indicator, so what the panel shows
    // and what the speaker plays cannot disagree.
    playVoice(audioContext, clickVoiceForAccent(accentForBeat(beat, isCompoundMeterRef.current)), time, BEAT_CLICK_S)

    // Light the beat when it SOUNDS, not when it is scheduled. The scheduler
    // runs ahead of the clock, so painting here would put the display ahead of
    // the click by up to 40% of a beat at 240 BPM.
    const paintId = window.setTimeout(() => {
      beatPaintTimeoutsRef.current = beatPaintTimeoutsRef.current.filter((id) => id !== paintId)
      if (isPlayingRef.current) {
        setCurrentBeat(beat)
      }
    }, beatPaintDelayMs(time, audioContext.currentTime))
    beatPaintTimeoutsRef.current.push(paintId)
  }

  // Schedule every click that falls inside the lookahead window, then re-arm.
  const scheduler = () => {
    const audioContext = audioContextRef.current
    if (!audioContext || !isPlayingRef.current) return

    const scheduleAhead = document.hidden ? HIDDEN_SCHEDULE_AHEAD_S : SCHEDULE_AHEAD_S
    const horizon = audioContext.currentTime + scheduleAhead
    const secondsPerBeat = 60.0 / bpmRef.current

    const moveOn = (steps: number) => {
      nextNoteTimeRef.current += steps * (secondsPerBeat / clicksInBeatRef.current)
      positionRef.current = advanceClicks(
        positionRef.current,
        steps,
        clicksInBeatRef.current,
        beatsPerMeasureRef.current,
      )
    }

    const countMissed = () =>
      missedClicks(nextNoteTimeRef.current, audioContext.currentTime, secondsPerBeat / clicksInBeatRef.current)

    // A new split starts on the next beat, even one that was slept through, so
    // the clicks missed after that beat are counted off in the new split.
    let missed = countMissed()
    const clicksToNextBeat = (clicksInBeatRef.current - positionRef.current.click) % clicksInBeatRef.current
    if (missed > 0 && missed >= clicksToNextBeat) {
      moveOn(clicksToNextBeat)
      clicksInBeatRef.current = clicksPerBeatRef.current
      missed = countMissed()
    }
    if (missed > 0) moveOn(missed)

    while (nextNoteTimeRef.current < horizon) {
      const { beat, click } = positionRef.current
      if (click === 0) {
        clicksInBeatRef.current = clicksPerBeatRef.current
        playBeat(audioContext, beat, nextNoteTimeRef.current)
      } else {
        playVoice(audioContext, SUBDIVISION_VOICE, nextNoteTimeRef.current, SUBDIVISION_CLICK_S)
      }
      moveOn(1)
    }

    timerIDRef.current = window.setTimeout(scheduler, SCHEDULER_INTERVAL_MS)
  }

  const stopMetronome = () => {
    cancelScheduler()
    cancelPendingBeatPaints()
    cleanupOscillators()

    setIsPlaying(false)
    isPlayingRef.current = false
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
    positionRef.current = { beat: 0, click: 0 }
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

  const handleTimeSignatureChange = (signature: TimeSignature) => {
    setTimeSignature(signature)

    // A new meter starts on its downbeat. Clicks already committed to the
    // audio clock still play out; only their paints are dropped, because the
    // cell they would light belongs to the old measure.
    if (isPlayingRef.current) {
      cancelPendingBeatPaints()
      // Part way through a split beat, its last clicks play out first.
      const { click } = positionRef.current
      positionRef.current = { beat: click === 0 ? 0 : -1, click }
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

          {/* On the grid of the step keys above, gap included: start takes half
              the row, and the clicks and the meter a quarter each. */}
          <div className={cn("grid grid-cols-4", beatsPerMeasure > 9 ? "gap-1" : "gap-1.5")}>
            {/* The label stays put, as on a drum machine: the lamp and
                aria-pressed carry the state. */}
            <Button
              variant="dark"
              onClick={handleToggleMetronome}
              aria-pressed={isPlaying}
              className={cn("col-span-2 px-0 narrow:gap-2", isPlaying && "key-down")}
            >
              <span className="lamp" data-lit={isPlaying} aria-hidden="true" />
              <span className="ink">
                Start / Stop<span className="sr-only"> metronome</span>
              </span>
            </Button>

            <Select
              value={String(clicksPerBeat)}
              onValueChange={(value) => setClicksPerBeat(Number(value) as ClicksPerBeat)}
            >
              <SelectTrigger className="min-w-0 gap-1 px-2.5 narrow:px-1.5" aria-label="Clicks per beat">
                <SelectValue>
                  <BeatNotes clicks={clicksPerBeat} isEighthBeat={isEighthBeat} />
                  <span className="sr-only">{clicksPerBeatName(clicksPerBeat)}</span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Clicks per beat</SelectLabel>
                  {CLICKS_PER_BEAT.map((clicks) => (
                    <SelectItem key={clicks} value={String(clicks)} textValue={String(clicks)}>
                      <span className="flex h-6 items-center gap-3">
                        <span className="flex w-8">
                          <BeatNotes clicks={clicks} isEighthBeat={isEighthBeat} />
                        </span>
                        <span aria-hidden="true">{clicks}</span>
                        <span className="sr-only">{clicksPerBeatName(clicks)}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <Select value={timeSignature} onValueChange={handleTimeSignatureChange}>
              <SelectTrigger className="min-w-0 gap-1 px-2.5 tracking-tight narrow:px-1.5" aria-label="Time signature">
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
            <span className="ink">Delay and reverb calculator</span>
            <svg
              viewBox="0 0 10 6"
              aria-hidden="true"
              className={cn("ink w-2.5 shrink-0 fill-current", isNotesExpanded && "[transform:rotate(180deg)]")}
            >
              <path d="M0 0h10L5 6z" />
            </svg>
          </button>
        </h2>

        <div id="delay-reverb-table" hidden={!isNotesExpanded} className="pt-4">
          {/* Side by side on the columns above, and one list on a phone. */}
          <div className="grid split:grid-cols-2 split:gap-x-6">
            {[noteDurations.slice(0, 6), noteDurations.slice(6)].map((rows, index) => (
              <table key={index} className="ink w-full border-collapse self-start text-base">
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
          <p className="ink mt-3 text-print-soft">
            Times are for the current tempo, {displayBpm} BPM.
            {(displayBpm > MAX_METRONOME_BPM || displayBpm < MIN_METRONOME_BPM) &&
              ` The metronome itself plays ${MIN_METRONOME_BPM} to ${MAX_METRONOME_BPM} BPM.`}
          </p>
        </div>
      </section>
    </>
  )
}

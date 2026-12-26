import { NoteDisplay } from "@/components/tuner/note-display"
import { ToneKeys } from "@/components/tuner/tone-keys"
import { TunerSettings } from "@/components/tuner/tuner-settings"
import { TuningIndicator } from "@/components/tuner/tuning-indicator"
import { Button } from "@/components/ui/button"
import { Fault } from "@/components/ui/fault"
import { Label } from "@/components/ui/label"
import { Section } from "@/components/ui/section"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useReferenceTone } from "@/hooks/use-reference-tone"
import { useSetting } from "@/hooks/use-setting"
import { useTuner } from "@/hooks/use-tuner"
import { useIsIdle, useWakeLock } from "@/hooks/use-wake-lock"
import { cn } from "@/lib/utils"
import { INSTRUMENT_IDS, INSTRUMENTS, type InstrumentId } from "@/utils/instruments"
import { DEFAULT_A4_FREQ } from "@/utils/note-utils"

/** A tuner left open lets the screen sleep after this long without a note. */
const SCREEN_AWAKE_MS = 5 * 60 * 1000

// Prerendered into the static HTML like the rest of the page. That is safe
// because useTuner touches the microphone and Web Audio only from effects,
// which never run during prerendering.
export default function Tuner() {
  const [referenceFreq] = useSetting("referenceFreq")
  const { playingNote, toneError, toggleTone, stopTone } = useReferenceTone(referenceFreq)
  // The tuner does not listen to the app's own tone.
  const isPlaying = playingNote !== null
  const [state, actions] = useTuner(isPlaying)
  const { title, strings } = INSTRUMENTS[state.instrument]

  const isReading = !isPlaying && state.signalDetected && state.tuningStatus !== null
  const tuningStatus = isReading ? state.tuningStatus : null
  const note = isReading ? (state.showOctave ? state.currentNote : state.currentNoteWithoutOctave) : null

  // Compared with the note on the readout, so the two cannot disagree.
  const isStringHeard = state.instrument !== "any" && strings.some((string) => string.note === state.currentNote)
  const heard = isStringHeard && tuningStatus && state.currentNote ? { note: state.currentNote, status: tuningStatus } : null

  // The display must not ask for a note the app cannot hear.
  let idleText: string | undefined
  if (isPlaying) idleText = `Playing ${playingNote}`
  else if (state.error) idleText = "Not listening"
  else if (state.needsUserGesture) idleText = "Standby"
  else if (state.isInitializing) idleText = "Starting"
  const isListening = idleText === undefined

  const isIdle = useIsIdle(isPlaying || state.signalDetected, SCREEN_AWAKE_MS)
  useWakeLock(isPlaying || (isListening && !isIdle))

  const needsTap = state.needsUserGesture && !state.error
  const hasNotice = needsTap || state.error !== null || toneError !== null

  return (
    // One column on a phone, in this order. Side by side the meter has the left
    // column with the tone keys under it. On an upright tablet it has the full
    // width, and sideways on a phone the settings go under it instead.
    <div
      className={cn(
        "grid grid-cols-1 gap-6 split:grid-cols-2",
        hasNotice ? "short:split:grid-rows-[auto_1fr_auto_auto]" : "short:split:grid-rows-[1fr_auto_auto]",
      )}
    >
      <Section
        title={title}
        tone="green"
        className={cn(
          "tablet:col-span-2 tablet:row-span-1",
          hasNotice
            ? "md:row-span-3 short:split:row-span-4 short:split:self-start"
            : "md:row-span-2 short:split:row-span-3",
        )}
      >
        <TuningIndicator cents={state.cents} tuningStatus={tuningStatus} />
      </Section>

      {/* What is stopping the tuner comes first. Autoplay rules hold audio
          until the page has had a user gesture. A tone is stopped before the
          microphone starts, because on an iPhone it can end the capture. */}
      {hasNotice && (
        <div className="flex flex-col gap-3 tablet:col-span-2">
          {needsTap && (
            <div className="flex flex-col items-center gap-2">
              <Button
                variant="dark"
                onClick={() => {
                  stopTone()
                  void actions.startWithGesture()
                }}
                className="w-full"
              >
                <span className="lamp lamp-blink" data-lit="true" aria-hidden="true" />
                Tap to start tuner
              </Button>
              <p className="text-center text-print-soft">Your browser needs a tap before it can listen.</p>
            </div>
          )}
          {state.error && (
            <>
              <Fault>{state.error}</Fault>
              <Button
                onClick={() => {
                  stopTone()
                  void actions.retry()
                }}
              >
                Try again<span className="sr-only">, retry microphone access</span>
              </Button>
            </>
          )}
          {toneError && <Fault>{toneError}</Fault>}
        </div>
      )}

      <NoteDisplay
        note={note}
        frequency={isReading ? state.displayFrequency : null}
        cents={state.cents}
        tuningStatus={tuningStatus}
        idleText={idleText}
        micLevel={isListening ? state.inputLevel : null}
      />

      <ToneKeys
        strings={strings}
        playingNote={playingNote}
        heard={heard}
        onPress={(string) => toggleTone(string, state.error === null)}
        className="-mt-2 md:order-1 short:order-none"
      />

      <div className="-mt-2 flex min-w-0 items-center justify-between gap-3 md:order-1 short:order-none">
        <Label htmlFor="instrument">Instrument</Label>
        <Select
          value={state.instrument}
          onValueChange={(value) => {
            stopTone()
            actions.setInstrument(value as InstrumentId)
          }}
        >
          {/* On the edges of the tone keys on a phone, and of the A4 keys beside them. */}
          <SelectTrigger id="instrument" className="w-[calc(50%-0.1875rem)] md:w-50 short:w-[calc(50%-0.1875rem)]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {INSTRUMENT_IDS.map((id) => (
              <SelectItem key={id} value={id}>
                {INSTRUMENTS[id].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <TunerSettings
        className="short:split:col-span-2"
        referenceFreq={state.referenceFreq}
        useFlats={state.useFlats}
        showOctave={state.showOctave}
        onToggleNotation={actions.toggleNotation}
        onToggleOctaveDisplay={actions.toggleOctaveDisplay}
        onAdjustReferenceFreq={actions.adjustReferenceFreq}
      />

      {/* Last, so nothing moves when it appears. */}
      {state.referenceFreq !== DEFAULT_A4_FREQ && (
        <Button
          onClick={actions.resetReferenceFreq}
          className="-mt-2 justify-self-end split:col-start-2 md:order-2 short:order-none"
        >
          Reset to {DEFAULT_A4_FREQ} Hz
        </Button>
      )}
    </div>
  )
}

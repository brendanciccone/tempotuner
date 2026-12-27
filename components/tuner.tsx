import { NoteDisplay } from "@/components/tuner/note-display"
import { TunerSettings } from "@/components/tuner/tuner-settings"
import { TuningIndicator } from "@/components/tuner/tuning-indicator"
import { Button } from "@/components/ui/button"
import { Fault } from "@/components/ui/fault"
import { Section } from "@/components/ui/section"
import { useTuner } from "@/hooks/use-tuner"

// Prerendered into the static HTML like the rest of the page. That is safe
// because useTuner touches the microphone and Web Audio only from effects,
// which never run during prerendering.
export default function Tuner() {
  const [state, actions] = useTuner()

  const isReading = state.signalDetected && state.tuningStatus !== null
  const tuningStatus = isReading ? state.tuningStatus : null
  const note = isReading ? (state.showOctave ? state.currentNote : state.currentNoteWithoutOctave) : null

  // The display must not ask for a note the app cannot hear.
  let idleText: string | undefined
  if (state.error) idleText = "Not listening"
  else if (state.needsUserGesture) idleText = "Standby"
  else if (state.isInitializing) idleText = "Starting"

  return (
    // On an upright tablet the meter takes the full width, with the readout and
    // the settings side by side under it.
    <div className="grid gap-6 split:grid-cols-2">
      <Section title="Chromatic tuner" tone="green" className="tablet:col-span-2">
        <TuningIndicator cents={state.cents} tuningStatus={tuningStatus} />
      </Section>

      <div className="flex min-w-0 flex-col gap-6 tablet:contents">
        {/* What is stopping the tuner comes first. Autoplay rules hold audio
            until the page has had a user gesture. */}
        {state.needsUserGesture && !state.error && (
          <div className="flex flex-col items-center gap-2 tablet:col-span-2">
            <Button variant="dark" onClick={() => void actions.startWithGesture()} className="w-full">
              <span className="lamp lamp-blink" data-lit="true" aria-hidden="true" />
              Tap to start tuner
            </Button>
            <p className="text-center text-print-soft">Your browser needs a tap before it can listen.</p>
          </div>
        )}

        {state.error && (
          <div className="flex flex-col gap-3 tablet:col-span-2">
            <Fault>{state.error}</Fault>
            <Button onClick={() => void actions.retry()}>
              Try again<span className="sr-only">, retry microphone access</span>
            </Button>
          </div>
        )}

        <NoteDisplay
          note={note}
          frequency={isReading ? state.displayFrequency : null}
          cents={state.cents}
          tuningStatus={tuningStatus}
          idleText={idleText}
        />

        <TunerSettings
          referenceFreq={state.referenceFreq}
          useFlats={state.useFlats}
          showOctave={state.showOctave}
          onToggleNotation={actions.toggleNotation}
          onToggleOctaveDisplay={actions.toggleOctaveDisplay}
          onAdjustReferenceFreq={actions.adjustReferenceFreq}
          onResetReferenceFreq={actions.resetReferenceFreq}
        />
      </div>
    </div>
  )
}

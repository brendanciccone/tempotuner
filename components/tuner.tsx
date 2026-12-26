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

  return (
    <div className="grid gap-6 md:grid-cols-[1.15fr_1fr]">
      <Section title="Chromatic tuner" tone="green">
        <TuningIndicator cents={state.cents} tuningStatus={tuningStatus} />
      </Section>

      <div className="flex min-w-0 flex-col gap-5">
        <NoteDisplay
          note={note}
          frequency={isReading ? state.displayFrequency : null}
          cents={state.cents}
          tuningStatus={tuningStatus}
        />

        {state.isInitializing && !state.error && !state.needsUserGesture && (
          <p className="flex items-center justify-center gap-3" role="status">
            <span className="lamp lamp-blink" data-lit="true" aria-hidden="true" />
            Waiting for the microphone
          </p>
        )}

        {/* Autoplay rules hold audio until the page has had a user gesture. */}
        {state.needsUserGesture && !state.error && (
          <div className="flex flex-col items-center gap-2">
            <Button variant="dark" onClick={() => void actions.startWithGesture()} className="w-full">
              <span className="lamp lamp-blink" data-lit="true" aria-hidden="true" />
              Tap to start tuner
            </Button>
            <p className="text-center text-print-soft">Your browser needs a tap before it can listen.</p>
          </div>
        )}

        {state.error && (
          <div className="flex flex-col gap-3">
            <Fault>{state.error}</Fault>
            <Button onClick={() => void actions.retry()}>
              Try again<span className="sr-only">, retry microphone access</span>
            </Button>
          </div>
        )}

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

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Section } from "@/components/ui/section"
import { Sign } from "@/components/ui/sign"
import { Switch } from "@/components/ui/switch"
import { DEFAULT_A4_FREQ, MAX_A4_FREQ, MIN_A4_FREQ } from "@/utils/note-utils"

interface TunerSettingsProps {
  referenceFreq: number
  useFlats: boolean
  showOctave: boolean
  onToggleNotation: () => void
  onToggleOctaveDisplay: () => void
  onAdjustReferenceFreq: (increment: number) => void
  onResetReferenceFreq: () => void
}

interface ToggleRowProps {
  id: string
  label: string
  checked: boolean
  onToggle: () => void
}

const ToggleRow = ({ id, label, checked, onToggle }: ToggleRowProps) => (
  <div className="flex items-center justify-between gap-3">
    <Label htmlFor={id}>{label}</Label>
    <div className="flex items-center gap-3">
      <span className="text-base text-print-soft" aria-hidden="true">
        {checked ? "On" : "Off"}
      </span>
      <Switch id={id} checked={checked} onCheckedChange={onToggle} />
    </div>
  </div>
)

export function TunerSettings({
  referenceFreq,
  useFlats,
  showOctave,
  onToggleNotation,
  onToggleOctaveDisplay,
  onAdjustReferenceFreq,
  onResetReferenceFreq,
}: TunerSettingsProps) {
  return (
    <Section title="Calibration" tone="blue">
      <div className="flex flex-col gap-4">
        <ToggleRow id="notation-toggle" label="Use flats" checked={useFlats} onToggle={onToggleNotation} />
        <ToggleRow id="octave-toggle" label="Show octave" checked={showOctave} onToggle={onToggleOctaveDisplay} />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-base font-semibold" id="reference-freq-label">
            A4 reference
          </span>
          <div className="ml-auto flex items-center gap-2 narrow:w-full" role="group" aria-labelledby="reference-freq-label">
            <Button size="icon" onClick={() => onAdjustReferenceFreq(-0.5)} disabled={referenceFreq <= MIN_A4_FREQ}>
              <Sign of="minus" />
              <span className="sr-only">Decrease reference frequency</span>
            </Button>
            {/* Live, because the − and + keys carry fixed labels: without this
                a screen reader hears nothing about the new value. */}
            <div
              aria-live="polite"
              aria-atomic="true"
              className="lens flex h-11 w-24 items-center narrow:flex-1 justify-center text-base font-semibold whitespace-nowrap tabular-nums"
            >
              {referenceFreq.toFixed(1)} Hz
            </div>
            <Button size="icon" onClick={() => onAdjustReferenceFreq(0.5)} disabled={referenceFreq >= MAX_A4_FREQ}>
              <Sign of="plus" />
              <span className="sr-only">Increase reference frequency</span>
            </Button>
          </div>
        </div>
        {referenceFreq !== DEFAULT_A4_FREQ && (
          <Button onClick={onResetReferenceFreq} className="self-end">
            Reset to {DEFAULT_A4_FREQ} Hz
          </Button>
        )}
      </div>
    </Section>
  )
}

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Section } from "@/components/ui/section"
import { SmallReadout } from "@/components/ui/segment-display"
import { Sign } from "@/components/ui/sign"
import { Switch } from "@/components/ui/switch"
import { MAX_A4_FREQ, MIN_A4_FREQ } from "@/utils/note-utils"

interface TunerSettingsProps {
  className?: string
  referenceFreq: number
  useFlats: boolean
  showOctave: boolean
  onToggleNotation: () => void
  onToggleOctaveDisplay: () => void
  onAdjustReferenceFreq: (increment: number) => void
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
      <span className="ink text-base text-print-soft" aria-hidden="true">
        {checked ? "On" : "Off"}
      </span>
      <Switch id={id} checked={checked} onCheckedChange={onToggle} />
    </div>
  </div>
)

export function TunerSettings({
  className,
  referenceFreq,
  useFlats,
  showOctave,
  onToggleNotation,
  onToggleOctaveDisplay,
  onAdjustReferenceFreq,
}: TunerSettingsProps) {
  return (
    <Section title="Calibration" tone="blue" className={className}>
      <div className="flex flex-col gap-4 short:split:grid short:split:grid-cols-2 short:split:gap-x-6">
        <ToggleRow id="notation-toggle" label="Use flats" checked={useFlats} onToggle={onToggleNotation} />
        <ToggleRow id="octave-toggle" label="Show octave" checked={showOctave} onToggle={onToggleOctaveDisplay} />

        <div className="flex flex-wrap items-center justify-between gap-2 short:split:col-start-2 short:split:row-span-2 short:split:row-start-1">
          <span className="ink text-base font-semibold" id="reference-freq-label">
            A4 reference
          </span>
          <div className="ml-auto flex items-center gap-2 narrow:w-full" role="group" aria-labelledby="reference-freq-label">
            <Button size="icon" className="narrow:shrink" onClick={() => onAdjustReferenceFreq(-0.5)} disabled={referenceFreq <= MIN_A4_FREQ}>
              <Sign of="minus" />
              <span className="sr-only">Decrease reference frequency</span>
            </Button>
            {/* Live, because the − and + keys carry fixed labels: without this
                a screen reader hears nothing about the new value. */}
            <div
              aria-live="polite"
              aria-atomic="true"
              className="lens [--glow-x:50%] flex h-11 w-24 shrink-0 items-center justify-center text-[0.9375rem] leading-none font-medium narrow:flex-1"
            >
              <span className="absolute top-0 right-0 bottom-0 left-0 z-1 overflow-hidden opacity-0">{referenceFreq.toFixed(1)} Hz</span>
              <span className="flex items-baseline gap-1.5" aria-hidden="true">
                <SmallReadout value={referenceFreq} digits={3} decimals={1} />
                <span className="lens-print">Hz</span>
              </span>
            </div>
            <Button size="icon" className="narrow:shrink" onClick={() => onAdjustReferenceFreq(0.5)} disabled={referenceFreq >= MAX_A4_FREQ}>
              <Sign of="plus" />
              <span className="sr-only">Increase reference frequency</span>
            </Button>
          </div>
        </div>
      </div>
    </Section>
  )
}

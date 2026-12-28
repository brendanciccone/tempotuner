import { cn } from "@/lib/utils"
import { INPUT_LEVELS } from "@/utils/audio-processing"

interface MicLevelProps {
  /** Segments to light, from 0 to INPUT_LEVELS. */
  level: number
  className?: string
}

/** How loud the microphone is, so a silent readout still shows it is working. */
export const MicLevel = ({ level, className }: MicLevelProps) => (
  <div
    role="meter"
    aria-label="Microphone level"
    aria-valuemin={0}
    aria-valuemax={INPUT_LEVELS}
    aria-valuenow={level}
    className={cn("flex items-center justify-between gap-2 text-base", className)}
  >
    <span className="lens-print" aria-hidden="true">Mic</span>
    <span className="flex gap-0.75" aria-hidden="true">
      {Array.from({ length: INPUT_LEVELS }, (_, index) => (
        <span
          key={index}
          data-lit={index < level}
          className={cn(
            "h-2.5 w-1.5 rounded-[1px] forced-colors:border forced-colors:border-[CanvasText]",
            index < level ? "bg-led" : "bg-led-off",
          )}
        />
      ))}
    </span>
  </div>
)

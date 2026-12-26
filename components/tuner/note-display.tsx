import { SegmentDisplay } from "@/components/ui/segment-display"
import { cn } from "@/lib/utils"

const STATUS_TEXT = {
  flat: "Tune up",
  sharp: "Tune down",
  "in-tune": "In tune",
} as const

const SPOKEN_ACCIDENTAL: Record<string, string> = { "#": " sharp", b: " flat" }

interface NoteDisplayProps {
  /** A note such as "A", "C#" or "Eb4", or null when nothing is heard. */
  note: string | null
  frequency: number | null
  cents: number
  tuningStatus: "flat" | "sharp" | "in-tune" | null
}

export function NoteDisplay({ note, frequency, cents, tuningStatus }: NoteDisplayProps) {
  const [, letter = "-", accidental = "", octave = ""] = /^([A-G])([#b]?)(\d*)$/.exec(note ?? "") ?? []
  const accidentalClass = (sign: string) =>
    cn("h-9 w-7 fill-none stroke-[3.5]", accidental === sign ? "stroke-led" : "stroke-led-off")

  return (
    <div className="lens flex items-center gap-4 px-5 py-4">
      <div className="flex items-end gap-1" aria-hidden="true">
        <SegmentDisplay value={letter} className="h-24" />
        <div className="flex h-24 flex-col justify-between">
          <svg viewBox="0 0 28 36" className={accidentalClass("#")}>
            <path d="M10 6v25M18 4v25M5 15l18-4M5 25l18-4" />
          </svg>
          {octave ? (
            <SegmentDisplay value={octave} className="h-10" />
          ) : (
            <svg viewBox="0 0 28 36" className={accidentalClass("b")}>
              <path d="M9 3v28c8-4 12-8 12-12s-6-6-12-1" />
            </svg>
          )}
        </div>
      </div>
      <div className="min-w-0 flex-1 text-right text-lg leading-snug font-semibold tabular-nums">
        {letter !== "-" && (
          <span className="sr-only">
            {letter}
            {SPOKEN_ACCIDENTAL[accidental]} {octave}
          </span>
        )}
        {frequency !== null && (
          <>
            <p>{frequency.toFixed(1)} Hz</p>
            <p>
              {cents > 0 ? "+" : ""}
              {cents} cents
            </p>
          </>
        )}
        <p role="status" className="text-xl">
          {tuningStatus === null ? "Play a note" : STATUS_TEXT[tuningStatus]}
        </p>
      </div>
    </div>
  )
}

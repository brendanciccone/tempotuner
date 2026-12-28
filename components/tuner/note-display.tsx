import { MicLevel } from "@/components/tuner/mic-level"
import { SegmentDisplay } from "@/components/ui/segment-display"
import { cn } from "@/lib/utils"

const STATUS_TEXT = {
  flat: "Tune up",
  sharp: "Tune down",
  "in-tune": "In tune",
} as const

const SPOKEN_ACCIDENTAL: Record<string, string> = { "#": " sharp", b: " flat" }

interface NoteDisplayProps {
  className?: string
  /** A note such as "A", "C#" or "Eb4", or null when nothing is heard. */
  note: string | null
  frequency: number | null
  cents: number
  tuningStatus: "flat" | "sharp" | "in-tune" | null
  /** The status line while there is no note to read. */
  idleText?: string
  /** How loud the microphone is, or null while it is not listening. */
  micLevel?: number | null
}

export function NoteDisplay({
  className,
  note,
  frequency,
  cents,
  tuningStatus,
  idleText = "Play a note",
  micLevel = null,
}: NoteDisplayProps) {
  const isLevelShown = frequency === null && micLevel !== null
  const [, letter = "-", accidental = "", octave = ""] = /^([A-G])([#b]?)(\d*)$/.exec(note ?? "") ?? []
  const signClass = (sign: string) =>
    cn("h-7 w-7 overflow-visible fill-none stroke-[3.5]", accidental === sign ? "sign-lit stroke-led" : "stroke-led-off")
  const sharp = (
    <svg viewBox="0 3.5 28 28" className={signClass("#")}>
      <path d="M10 6v25M18 4v25M5 15l18-4M5 25l18-4" />
    </svg>
  )
  const flat = (
    <svg viewBox="0 4.75 28 28" strokeLinejoin="round" className={signClass("b")}>
      <path d="M9 3v28c8-4 12-8 12-12s-6-6-12-1" />
    </svg>
  )

  return (
    <div className={cn("lens flex items-center gap-4 px-5 py-4", className)}>
      <div className="flex items-end gap-1" aria-hidden="true">
        <SegmentDisplay value={letter} className="h-24" />
        <div className="flex h-24 flex-col justify-between">
          {/* The octave takes the lower place, so the two signs share the upper
              one: the flat must not vanish with it. */}
          {octave && accidental === "b" ? flat : sharp}
          {octave ? <SegmentDisplay value={octave} className="h-10" /> : flat}
        </div>
      </div>
      <div className="min-w-0 flex-1 text-right text-lg leading-tight font-medium tracking-[0.01em] tabular-nums">
        {letter !== "-" && (
          <span className="sr-only">
            {letter}
            {SPOKEN_ACCIDENTAL[accidental]} {octave}
          </span>
        )}
        {frequency !== null && (
          <>
            <p className="text-base">{frequency.toFixed(1)} Hz</p>
            <p>
              {cents > 0 ? "+" : ""}
              {cents} cents
            </p>
          </>
        )}
        {/* The level is as wide as the status line under it, and hangs above
            it, so the line stays where it is. */}
        <div className={cn("relative", isLevelShown && "ml-auto w-max max-w-full")}>
          {isLevelShown && <MicLevel level={micLevel} className="absolute right-0 bottom-full w-max min-w-full" />}
          <p role="status" className="text-[1.625rem] narrow:text-xl short:text-[1.375rem]">
            {tuningStatus === null ? idleText : STATUS_TEXT[tuningStatus]}
          </p>
        </div>
      </div>
    </div>
  )
}

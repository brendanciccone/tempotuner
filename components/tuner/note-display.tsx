import type { ReactNode } from "react"
import { MicLevel } from "@/components/tuner/mic-level"
import { SegmentDisplay, SmallReadout } from "@/components/ui/segment-display"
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

const READOUT_SIZE = "h-5 narrow:h-[0.9375rem]"

interface ReadingProps {
  /** The reading as it is spoken. */
  text: string
  unit: string
  isSecond?: boolean
  children: ReactNode
}

/** One line of the reading: the unit, printed on the glass, and the number, lit in
    segments. The words lie over both, unseen, so that a finger feeling its way
    around the screen finds them where the number is. */
const Reading = ({ text, unit, isSecond = false, children }: ReadingProps) => {
  const row = isSecond ? "row-start-2" : "row-start-1"
  return (
    <>
      <p className={cn("relative z-1 col-span-full col-start-1 w-full self-stretch overflow-hidden opacity-0", row)}>{text}</p>
      <span aria-hidden="true" className={cn("lens-print col-start-1 justify-self-start", row)}>
        {unit}
      </span>
      <div className={cn("col-start-2", row)}>{children}</div>
    </>
  )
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
    <div className={cn("lens flex flex-wrap items-center gap-4 px-5 py-4 narrow:gap-3 narrow:px-4", className)}>
      <div className="flex items-end gap-1" aria-hidden="true">
        <SegmentDisplay value={letter} className="h-24" />
        <div className="flex h-24 flex-col justify-between">
          {/* The octave takes the lower place, so the two signs share the upper
              one: the flat must not vanish with it. */}
          {octave && accidental === "b" ? flat : sharp}
          {octave ? <SegmentDisplay value={octave} className="h-10" /> : flat}
        </div>
      </div>
      {/* With the text enlarged there is no room beside the letter, and the
          reading goes under it. It keeps the height of a full reading, with the
          status at the foot, so nothing moves when a note starts or stops. */}
      <div className="flex min-h-[5.875rem] min-w-[8rem] flex-1 flex-col justify-end text-right text-lg leading-tight font-medium tracking-[0.01em] tabular-nums narrow:min-h-[5rem] narrow:min-w-[min(100%,6.25rem)]">
        {letter !== "-" && (
          <span className="sr-only">
            {letter}
            {SPOKEN_ACCIDENTAL[accidental]} {octave}
          </span>
        )}
        {frequency !== null && (
          <div className="mb-1.5 ml-auto grid w-max grid-cols-[auto_auto] items-baseline justify-items-end gap-x-3 gap-y-2 text-base leading-none narrow:gap-x-1.5">
            <Reading text={`${frequency.toFixed(1)} Hz`} unit="Hz">
              <SmallReadout value={frequency} digits={4} decimals={1} className={READOUT_SIZE} />
            </Reading>
            <Reading text={`${cents > 0 ? "+" : ""}${cents} cents`} unit="cents" isSecond>
              <SmallReadout value={cents} digits={2} isSigned className={READOUT_SIZE} />
            </Reading>
          </div>
        )}
        {/* The level is as wide as the status line under it, and hangs above
            it, so the line stays where it is. */}
        <div className={cn("relative", isLevelShown && "ml-auto w-max max-w-full")}>
          {isLevelShown && <MicLevel level={micLevel} className="absolute right-0 bottom-full w-max min-w-full" />}
          <p role="status" className="text-[1.625rem] short:text-[1.375rem] narrow:text-xl short:narrow:text-xl">
            {tuningStatus === null ? idleText : STATUS_TEXT[tuningStatus]}
          </p>
        </div>
      </div>
    </div>
  )
}

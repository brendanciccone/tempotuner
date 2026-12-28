import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { StringNote } from "@/utils/instruments"
import type { TuningStatus } from "@/utils/note-utils"

interface ToneKeysProps {
  strings: readonly StringNote[]
  /** The note sounding now, such as "E2". */
  playingNote: string | null
  /** The string being tuned and how it stands, or null when none is. */
  heard: { note: string; status: TuningStatus } | null
  onPress: (string: StringNote) => void
  className?: string
}

const SPOKEN_STATUS: Record<TuningStatus, string> = {
  flat: ", tune up",
  sharp: ", tune down",
  "in-tune": ", in tune",
}

/** Which way to turn the peg. Drawn on the lamp's 12 units, in its place. */
const ARROW = { flat: "M6 .3 12.2 11.4H-.2z", sharp: "M6 11.7 12.2 .6H-.2z" } as const

/**
 * A key for each open string, which plays it. The lamp is red while it plays;
 * while that string is being tuned it turns into an arrow the way to go, then
 * a green lamp with a tick, so the shape says what the colour does.
 */
export const ToneKeys = ({ strings, playingNote, heard, onPress, className }: ToneKeysProps) => {
  const isRow = strings.length > 1
  return (
    <div role="group" aria-label="Reference tone" className={cn("flex min-w-0 gap-1.5", className)}>
      {strings.map((string) => {
        const { note } = string
        const isPlaying = note === playingNote
        const status = heard?.note === note ? heard.status : null
        return (
          <Button
            key={note}
            variant="dark"
            onClick={() => onPress(string)}
            aria-pressed={isPlaying}
            className={cn("min-w-0 flex-1 px-0", isRow && "flex-col gap-1 pt-1 leading-4", isPlaying && "key-down")}
          >
            {status === "flat" || status === "sharp" ? (
              <svg viewBox="0 0 12 12" aria-hidden="true" className="lamp-arrow h-3 w-3 shrink-0 overflow-visible">
                <path d={ARROW[status]} />
              </svg>
            ) : (
              <span
                className="lamp"
                data-tone={status ? "green" : undefined}
                data-lit={isPlaying || status !== null}
                aria-hidden="true"
              >
                {status && (
                  <svg viewBox="0 0 12 12" className="lamp-tick absolute top-0 left-0 z-10 h-3 w-3">
                    <path d="M2.8 6.3 5.1 8.7 9.2 3.7" />
                  </svg>
                )}
              </span>
            )}
            <span className="ink relative">
              <span className={cn(isRow && "sr-only")}>Play</span> {note}
              {status && <span className="sr-only">{SPOKEN_STATUS[status]}</span>}
            </span>
          </Button>
        )
      })}
    </div>
  )
}

import { cn } from "@/lib/utils"

/** Distance from one character to the next; each is drawn 60 wide. */
const ADVANCE = 72
const CELL_WIDTH = 60
/** The segments reach from here to TOP_EDGE + CELL_HEIGHT, and the drawing is
    cropped to them, so its box lines up with the text and symbols beside it. */
const TOP_EDGE = 2
const CELL_HEIGHT = 96
/** Room for the slant, which leans the foot of the first character left. */
const SLANT = 8
const THICKNESS = 10
const GAP = 2

const horizontal = (x1: number, x2: number, y: number): string => {
  const [a, b, h] = [x1 + GAP, x2 - GAP, THICKNESS / 2]
  return `${a},${y} ${a + h},${y - h} ${b - h},${y - h} ${b},${y} ${b - h},${y + h} ${a + h},${y + h}`
}

const vertical = (x: number, y1: number, y2: number): string => {
  const [a, b, h] = [y1 + GAP, y2 - GAP, THICKNESS / 2]
  return `${x},${a} ${x + h},${a + h} ${x + h},${b - h} ${x},${b} ${x - h},${b - h} ${x - h},${a + h}`
}

const [LEFT, CENTRE, RIGHT] = [7, 30, 53]
const [TOP, MIDDLE, BOTTOM] = [7, 50, 93]

// Clockwise from the top like a seven-segment digit, with the middle bar split
// in two and two centre uprights, which are what tell B from 8 and D from 0.
const SEGMENTS = {
  a: horizontal(LEFT, RIGHT, TOP),
  b: vertical(RIGHT, TOP, MIDDLE),
  c: vertical(RIGHT, MIDDLE, BOTTOM),
  d: horizontal(LEFT, RIGHT, BOTTOM),
  e: vertical(LEFT, MIDDLE, BOTTOM),
  f: vertical(LEFT, TOP, MIDDLE),
  g: horizontal(LEFT, CENTRE, MIDDLE),
  h: horizontal(CENTRE, RIGHT, MIDDLE),
  i: vertical(CENTRE, TOP + THICKNESS / 2, MIDDLE),
  j: vertical(CENTRE, MIDDLE, BOTTOM - THICKNESS / 2),
} as const

const GLYPHS: Record<string, string> = {
  "0": "abcdef",
  "1": "bc",
  "2": "abdegh",
  "3": "abcdgh",
  "4": "bcfgh",
  "5": "acdfgh",
  "6": "acdefgh",
  "7": "abc",
  "8": "abcdefgh",
  "9": "abcdfgh",
  A: "abcefgh",
  B: "abcdhij",
  C: "adef",
  D: "abcdij",
  E: "adefgh",
  F: "aefgh",
  G: "acdefh",
  "-": "gh",
  " ": "",
}

interface SegmentDisplayProps {
  /** Digits, the note letters A to G, "-" and spaces. Anything else stays dark. */
  value: string
  className?: string
}

/**
 * An LED segment readout, unlit segments included. Drawn rather than set in a
 * font, so it looks the same in every browser. Hidden from assistive tech:
 * whoever renders it says the value in text.
 */
export const SegmentDisplay = ({ value, className }: SegmentDisplayProps) => {
  const cells = [...value].map((character, index) => {
    const lit = GLYPHS[character] ?? ""
    return Object.entries(SEGMENTS).map(([name, points]) => ({
      key: `${index}${name}`,
      points,
      x: index * ADVANCE,
      isLit: lit.includes(name),
    }))
  })
  const segments = cells.flat()
  // Two drawings, one over the other, because Safari only applies a CSS filter
  // (the glow) to a whole <svg>, not to a group inside one.
  const draw = (isLit: boolean) => (
    <svg
      viewBox={`0 ${TOP_EDGE} ${(value.length - 1) * ADVANCE + CELL_WIDTH + SLANT} ${CELL_HEIGHT}`}
      // Too long a value shrinks onto the foot of the first digit.
      preserveAspectRatio="xMinYMax"
      className={cn("h-24 w-auto max-w-full overflow-visible [grid-area:1/1]", isLit ? "segments-lit" : "segments-off", className)}
    >
      {isLit && (
        <defs>
          {/* The same in every display, so it does not matter whose is used. */}
          <radialGradient id="segment-light">
            <stop stopColor="var(--led-hot)" />
            <stop offset="0.55" stopColor="var(--led-core)" />
            <stop offset="1" stopColor="var(--led)" />
          </radialGradient>
        </defs>
      )}
      <g transform={`translate(${SLANT} 0) skewX(-5)`}>
        {segments
          .filter((segment) => segment.isLit === isLit)
          .map(({ key, points, x }) => (
            <polygon key={key} points={points} transform={`translate(${x} 0)`} />
          ))}
      </g>
    </svg>
  )

  return (
    <div aria-hidden="true" className="grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start">
      {draw(false)}
      {draw(true)}
    </div>
  )
}

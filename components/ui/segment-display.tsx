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

const horizontal = (x1: number, x2: number, y: number, thickness = THICKNESS): string => {
  const [a, b, h] = [x1 + GAP, x2 - GAP, thickness / 2]
  return `${a},${y} ${a + h},${y - h} ${b - h},${y - h} ${b},${y} ${b - h},${y + h} ${a + h},${y + h}`
}

const vertical = (x: number, y1: number, y2: number, thickness = THICKNESS): string => {
  const [a, b, h] = [y1 + GAP, y2 - GAP, thickness / 2]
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

/** A small digit is a plain seven segments, and stouter, to hold up at the size of
    the text beside it. */
const SMALL = 14
const SMALL_SEGMENTS = {
  a: horizontal(LEFT, RIGHT, TOP, SMALL),
  b: vertical(RIGHT, TOP, MIDDLE, SMALL),
  c: vertical(RIGHT, MIDDLE, BOTTOM, SMALL),
  d: horizontal(LEFT, RIGHT, BOTTOM, SMALL),
  e: vertical(LEFT, MIDDLE, BOTTOM, SMALL),
  f: vertical(LEFT, TOP, MIDDLE, SMALL),
  g: horizontal(LEFT, RIGHT, MIDDLE, SMALL),
} as const

const block = (x1: number, y1: number, x2: number, y2: number): string => `${x1},${y1} ${x2},${y1} ${x2},${y2} ${x1},${y2}`

/** A sign has a place of its own, as on a panel meter: a bar, and the uprights that
    make it a plus. Square ended, because points this small make it a division sign. */
const SIGN_SEGMENTS = {
  bar: block(CENTRE - 24, MIDDLE - SMALL / 2, CENTRE + 24, MIDDLE + SMALL / 2),
  upper: block(CENTRE - SMALL / 2, MIDDLE - 25, CENTRE + SMALL / 2, MIDDLE - SMALL / 2 - 1.5),
  lower: block(CENTRE - SMALL / 2, MIDDLE + SMALL / 2 + 1.5, CENTRE + SMALL / 2, MIDDLE + 25),
} as const
/** How much further on the digits after a point stand. */
const POINT_ROOM = 15
const SIGNS: Record<string, string[]> = { "+": ["bar", "upper", "lower"], "-": ["bar"] }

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

/** Small lettering is narrower than the digits, so that a message fits on one line,
    and stouter. */
const LETTER = 16
const [LETTER_RIGHT, LETTER_WIDTH, LETTER_ADVANCE] = [45, 52, 63]
const LETTER_CENTRE = (LEFT + LETTER_RIGHT) / 2
/** From a corner to the middle, where two of them join up. */
const diagonal = (dx: 1 | -1, dy: 1 | -1): string =>
  [[9.5, 34], [9.5, 8], [0, -13], [0, 13]].map(([x, y]) => `${LETTER_CENTRE + dx * x},${MIDDLE + dy * y}`).join(" ")
const LETTER_SEGMENTS: Record<string, string> = {
  a: horizontal(LEFT, LETTER_RIGHT, TOP, LETTER),
  b: vertical(LETTER_RIGHT, TOP, MIDDLE, LETTER),
  c: vertical(LETTER_RIGHT, MIDDLE, BOTTOM, LETTER),
  d: horizontal(LEFT, LETTER_RIGHT, BOTTOM, LETTER),
  e: vertical(LEFT, MIDDLE, BOTTOM, LETTER),
  f: vertical(LEFT, TOP, MIDDLE, LETTER),
  g: horizontal(LEFT, LETTER_RIGHT, MIDDLE, LETTER),
  /** The right half of the middle bar, and the foot of an upright. */
  h: horizontal(LETTER_CENTRE - 6, LETTER_RIGHT, MIDDLE, LETTER),
  j: vertical(LETTER_CENTRE, MIDDLE + 5, BOTTOM, LETTER),
  /** An I and a T, which are easily taken for each other: the full height, and the
      full width over an upright that goes down to the foot. */
  o: vertical(LETTER_CENTRE, TOP - 7, BOTTOM + 7, LETTER),
  s: block(LEFT - 7, TOP - 7, LETTER_RIGHT + 7, TOP + 7),
  t: vertical(LETTER_CENTRE, TOP + 3, BOTTOM + 7, LETTER),
  /** The leg of an R, which is all that makes it one and not a P. */
  r: `22,${MIDDLE + 9} 37,${MIDDLE + 9} ${LETTER_RIGHT + 8},${BOTTOM + 7} ${LETTER_RIGHT - 7},${BOTTOM + 7}`,
  k: diagonal(-1, -1),
  l: diagonal(1, -1),
  m: diagonal(-1, 1),
  n: diagonal(1, 1),
}
/** What shows unlit behind a letter. The rest would only be a smudge. */
const LETTER_GHOST = "abcdefg"

/** Capitals, but for b and d: as capitals they are too like 8 and 0, and each other. */
const LETTERS: Record<string, string> = {
  A: "abcefg", B: "cdefg", C: "adef", D: "bcdeg", E: "adefg", F: "aefg", G: "acdefh", H: "bcefg", I: "o",
  J: "bcde", K: "efln", L: "def", M: "bcefkl", N: "bcefkn", O: "abcdef", P: "abefg", Q: "abcdefn", R: "abefgr",
  S: "acdfg", T: "st", U: "bcdef", V: "eflm", W: "bcefmn", X: "klmn", Y: "bfgj", Z: "adlm",
}

interface Segment {
  key: string
  points: string
  /** How far along the display its character stands. */
  x: number
  isLit: boolean
}

interface DrawingProps {
  segments: Segment[]
  /** From the first character to the end of the last, upright. */
  width: number
  className?: string
  isSmall?: boolean
  /** Whether one too long for its place may shrink onto its foot. */
  canShrink?: boolean
}

/** Hidden from assistive tech: whoever renders it says the value in text. */
const Drawing = ({ segments, width, className, isSmall = false, canShrink = !isSmall }: DrawingProps) => {
  // Two drawings, one over the other, because Safari only applies a CSS filter
  // (the glow) to a whole <svg>, not to a group inside one.
  const draw = (isLit: boolean) => (
    <svg
      viewBox={`0 ${TOP_EDGE} ${width + SLANT} ${CELL_HEIGHT}`}
      // Too long a value shrinks onto the foot of the first digit.
      preserveAspectRatio="xMinYMax"
      className={cn(
        "h-24 w-auto overflow-visible [grid-area:1/1]",
        isLit ? "segments-lit" : "segments-off",
        isSmall && "segments-small",
        canShrink && "max-w-full",
        className,
      )}
    >
      {isLit && !isSmall && (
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
    // A small number never shrinks: with the text enlarged it would shrink to nothing.
    <div aria-hidden="true" className={cn("grid justify-items-start", canShrink ? "min-w-0 max-w-full grid-cols-[minmax(0,1fr)]" : "shrink-0")}>
      {draw(false)}
      {draw(true)}
    </div>
  )
}

interface SegmentDisplayProps {
  /** Digits, the note letters A to G, "-" and spaces. Anything else stays dark. */
  value: string
  className?: string
}

/**
 * An LED segment readout, unlit segments included. Drawn rather than set in a
 * font, so it looks the same in every browser.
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
  return <Drawing segments={cells.flat()} width={(value.length - 1) * ADVANCE + CELL_WIDTH} className={className} />
}

interface SmallReadoutProps {
  value: number
  /** How many digits there are before the point, lit or not. */
  digits: number
  decimals?: 0 | 1
  /** Whether it takes a plus or a minus, which has a place of its own in front. */
  isSigned?: boolean
  className?: string
}

/** A number in small LED digits, for a reading beside its printed unit. */
export const SmallReadout = ({ value, digits, decimals = 0, isSigned = false, className }: SmallReadoutProps) => {
  const [whole, fraction = ""] = Math.abs(value).toFixed(decimals).split(".")
  // Places are kept for a sign and the digits after it, so a single figure takes a
  // nought in front, or the sign would stand off on its own.
  const characters = [...(isSigned ? whole.padStart(digits, "0") : whole.padStart(digits)), ...fraction]
  const first = isSigned ? 1 : 0
  const pointAfter = characters.length - fraction.length
  const placeOf = (index: number) => (first + index) * ADVANCE + (fraction && index >= pointAfter ? POINT_ROOM : 0)
  const segments: Segment[] = characters.flatMap((character, index) =>
    Object.entries(SMALL_SEGMENTS).map(([name, points]) => ({
      key: `${index}${name}`,
      points,
      x: placeOf(index),
      isLit: (GLYPHS[character] ?? "").includes(name),
    })),
  )
  if (isSigned) {
    const lit = SIGNS[value > 0 ? "+" : value < 0 ? "-" : ""] ?? []
    for (const [name, points] of Object.entries(SIGN_SEGMENTS)) segments.push({ key: name, points, x: 0, isLit: lit.includes(name) })
  }
  if (fraction) {
    const x = (placeOf(pointAfter - 1) + RIGHT + placeOf(pointAfter) + LEFT) / 2
    segments.push({ key: "point", points: block(x - SMALL / 2, BOTTOM - SMALL / 2, x + SMALL / 2, BOTTOM + SMALL / 2), x: 0, isLit: true })
  }
  return <Drawing segments={segments} width={placeOf(characters.length - 1) + CELL_WIDTH} className={cn("h-[1.125rem]", className)} isSmall />
}

/** Words in small LED segments, in the capitals such displays have. What the display
    cannot spell stays dark, so say the words in text beside it. */
export const SegmentText = ({ text, className }: { text: string; className?: string }) => (
  <span className="flex flex-wrap justify-end gap-x-2 gap-y-1.5 narrow:gap-x-1.5">
    {text.toUpperCase().split(" ").filter(Boolean).map((word, at) => {
      const segments = [...word].flatMap((character, index) => {
        // A figure takes the same bars. Its middle one is in two halves elsewhere.
        const lit = LETTERS[character] ?? (GLYPHS[character] ?? "").replace("gh", "g")
        return [...new Set([...LETTER_GHOST, ...lit])].map((name) => ({
          key: `${index}${name}`,
          points: LETTER_SEGMENTS[name],
          x: index * LETTER_ADVANCE,
          isLit: lit.includes(name),
        }))
      })
      return <Drawing key={at} segments={segments} width={(word.length - 1) * LETTER_ADVANCE + LETTER_WIDTH} className={cn("h-[1.125rem]", className)} isSmall canShrink />
    })}
  </span>
)

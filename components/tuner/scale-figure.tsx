/** Stroke, corner and box of the figures, on the wordmark's rounded-square plan. */
const WEIGHT = 2.4
const HEIGHT = 14
const GAP = 2.6

const FIGURES: Record<string, { width: number; d: string }> = {
  "0": { width: 10, d: "M4 1.2h2a2.8 2.8 0 0 1 2.8 2.8v6a2.8 2.8 0 0 1-2.8 2.8h-2a2.8 2.8 0 0 1-2.8-2.8v-6a2.8 2.8 0 0 1 2.8-2.8z" },
  "1": { width: 5.4, d: "M0 1.2h4.2v12.8" },
  "3": { width: 10, d: "M.4 1.2h5.4a2.8 2.8 0 0 1 2.8 2.8 2.8 2.8 0 0 1-2.8 2.8h-3.4M5.8 6.8a3 3 0 0 1 3 3 3 3 0 0 1-3 3h-5.6" },
  "5": { width: 10, d: "M9.2 1.2h-7.6v5.2h4.2a3 3 0 0 1 3 3v.4a3 3 0 0 1-3 3h-5.4" },
}

/** The numbers on the scale, which are all that there are figures for. */
export type ScaleNumber = 0 | 10 | 30 | 50

/** How far a number reaches either side of its middle, and above and below it. */
export const figureReach = (value: ScaleNumber) => {
  const digits = [...String(value)]
  const width = digits.reduce((sum, digit) => sum + FIGURES[digit].width, 0) + GAP * (digits.length - 1)
  return { x: width / 2, y: HEIGHT / 2 }
}

interface ScaleFigureProps {
  value: ScaleNumber
  /** The middle of the number. */
  x: number
  y: number
}

/** A number on the meter's scale, drawn like the wordmark rather than set in type. */
export const ScaleFigure = ({ value, x, y }: ScaleFigureProps) => {
  const reach = figureReach(value)
  let at = 0
  return (
    <g
      data-testid="scale-figure"
      data-value={value}
      transform={`translate(${(x - reach.x).toFixed(3)} ${(y - reach.y).toFixed(3)})`}
      fill="none"
      stroke="currentColor"
      strokeWidth={WEIGHT}
      strokeLinejoin="miter"
    >
      {[...String(value)].map((digit, index) => {
        const { width, d } = FIGURES[digit]
        const start = at
        at += width + GAP
        return <path key={index} d={d} transform={`translate(${start} 0)`} />
      })}
    </g>
  )
}

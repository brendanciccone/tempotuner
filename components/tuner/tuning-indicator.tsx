import { ScaleFigure, type ScaleNumber, figureReach } from "@/components/tuner/scale-figure"
import { WORDMARK } from "@/components/wordmark"
import { cn } from "@/lib/utils"
import { inTuneWindow, METER_RANGE_CENTS, STAYS_IN_TUNE_CENTS } from "@/utils/note-utils"

// The dial, in SVG units. The needle turns on a pivot below the window.
const WIDTH = 340
const HEIGHT = 200
const PIVOT = { x: WIDTH / 2, y: 232 }
const SCALE_RADIUS = 180
/** Needle travel either side of centre, in degrees. */
const SWEEP = 45

/** One cent-to-degree mapping for the needle, the zone and the scale. */
const angleOf = (cents: number) => (cents / METER_RANGE_CENTS) * SWEEP

const pointAt = (cents: number, radius: number) => {
  const radians = (angleOf(cents) * Math.PI) / 180
  return { x: PIVOT.x + Math.sin(radians) * radius, y: PIVOT.y - Math.cos(radians) * radius }
}

const arc = (from: number, to: number, radius: number) => {
  const [start, end] = [pointAt(from, radius), pointAt(to, radius)]
  return `M ${start.x.toFixed(3)} ${start.y.toFixed(3)} A ${radius} ${radius} 0 0 1 ${end.x.toFixed(3)} ${end.y.toFixed(3)}`
}

/** The numbered ticks are the longest and heaviest. */
const TICK = { numbered: { length: 12, weight: 2.4 }, ten: { length: 9, weight: 1.7 }, five: { length: 5.5, weight: 1.1 } }

/** The maker's three stripes, as under the header, put to work: they line the scale
    where a note is out of tune, and stop at the widest that the green zone gets. */
const STRIPES = ["stroke-panel-red", "stroke-panel-orange", "stroke-panel-mustard"]
const STRIPE_WIDTH = 3.2
const STRIPE_RADIUS = SCALE_RADIUS - 5.6
/** Where the last stripe ends. */
const SCALE_FOOT = STRIPE_RADIUS - (STRIPES.length - 0.5) * STRIPE_WIDTH

const LABELS: { at: number; value: ScaleNumber }[] = [
  { at: -50, value: 50 },
  { at: -30, value: 30 },
  { at: -10, value: 10 },
  { at: 0, value: 0 },
  { at: 10, value: 10 },
  { at: 30, value: 30 },
  { at: 50, value: 50 },
]
/** Every five cents. */
const TICKS = Array.from({ length: 21 }, (_, index) => index * 5 - METER_RANGE_CENTS)
const tickAt = (at: number) => (LABELS.some((label) => label.at === at) ? TICK.numbered : at % 10 === 0 ? TICK.ten : TICK.five)

/** Where a number goes: beyond its tick by the same clear space wherever it is on
    the arc, although it is wider than it is tall. */
const labelAt = ({ at, value }: (typeof LABELS)[number]) => {
  const radians = (angleOf(at) * Math.PI) / 180
  const reach = figureReach(value)
  return pointAt(at, SCALE_RADIUS + TICK.numbered.length + 5 + Math.hypot(Math.sin(radians) * reach.x, Math.cos(radians) * reach.y))
}

const LAMPS = [
  { status: "flat", label: "Flat", tone: "red" },
  { status: "in-tune", label: "In tune", tone: "green" },
  { status: "sharp", label: "Sharp", tone: "red" },
] as const

/** Pointing straight up, and tapering towards the scale. It runs on below the
    pivot, so it always reaches the foot of the window, or the cover there. */
const needle = (tip: number, foot: number) => {
  return `M ${PIVOT.x - foot} ${FOOT} L ${PIVOT.x - tip} ${NEEDLE_TOP} h ${tip * 2} L ${PIVOT.x + foot} ${FOOT} Z`
}
const FOOT = PIVOT.y + 60
const NEEDLE_TOP = PIVOT.y - SCALE_RADIUS - 14
/** Half the width of the needle's shadow, which fades out to either side of it and,
    with the same stops around its end, beyond the tip. */
const SHADOW = 5.5
const SHADOW_STOPS = [[0, 0.4], [0.4, 0.14], [1, 0]].map(([offset, opacity]) => (
  <stop key={offset} offset={offset} stopColor="var(--dial-print)" stopOpacity={opacity} />
))
const NEEDLE_CLASS = "transition-transform duration-150 ease-out motion-reduce:transition-none"

const VIEW_BOX = `0 0 ${WIDTH} ${HEIGHT}`
/** A window taller than the drawing leaves some of what is spare below it, but not
    so much that the cover at its foot stops hiding the pivot. */
const WINDOW_CLASS = "grid grid-cols-1 grid-rows-[4fr_auto_5fr]"
const DIAL_CLASS = "block w-full [grid-area:2/1] short:max-h-[max(8rem,calc(100vh-12rem))]"

interface TuningIndicatorProps {
  cents: number
  /** Null when nothing is heard. */
  tuningStatus: "flat" | "sharp" | "in-tune" | null
}

/**
 * The needle meter. Hidden from assistive tech, because the readout beside it
 * says the cents and the status in text.
 */
export function TuningIndicator({ cents, tuningStatus }: TuningIndicatorProps) {
  const isReading = tuningStatus !== null
  const zone = inTuneWindow(tuningStatus)
  const clampedCents = Math.min(Math.max(cents, -METER_RANGE_CENTS), METER_RANGE_CENTS)
  const needleStyle = {
    transform: `rotate(${isReading ? angleOf(clampedCents) : 0}deg)`,
    transformOrigin: `${PIVOT.x}px ${PIVOT.y}px`,
  }

  return (
    // Beside the settings, the meter grows until both columns end level.
    <div className="bezel flex flex-col p-2.5 md:max-h-74 md:flex-1 tablet:max-h-none short:max-h-[calc(100vh-8.625rem)] short:min-h-max short:flex-1" aria-hidden="true">
      <div className={cn("dial flex-1 text-dial-print", WINDOW_CLASS)} data-lit={isReading}>
        {/* The card's print and what moves over it, in two drawings of one size,
            because only the print is masked like ink. The mask lifts the print
            over anything without a position, so the needle's window has one. */}
        <svg viewBox={VIEW_BOX} className={cn(DIAL_CLASS, "ink")}>
          <g data-testid="stripes" fill="none" strokeWidth={STRIPE_WIDTH} className="forced-colors:hidden">
            {STRIPES.map((colour, index) => {
              const radius = STRIPE_RADIUS - index * STRIPE_WIDTH
              return (
                <path
                  key={colour}
                  d={`${arc(-METER_RANGE_CENTS, -STAYS_IN_TUNE_CENTS, radius)} ${arc(STAYS_IN_TUNE_CENTS, METER_RANGE_CENTS, radius)}`}
                  className={colour}
                />
              )
            })}
          </g>
          <path
            data-testid="in-tune-zone"
            d={arc(-zone, zone, SCALE_RADIUS + TICK.numbered.length / 2)}
            fill="none"
            strokeWidth={TICK.numbered.length}
            className="stroke-panel-green"
          />
          <path data-testid="scale" d={arc(-METER_RANGE_CENTS, METER_RANGE_CENTS, SCALE_RADIUS)} fill="none" stroke="currentColor" strokeWidth={2} />
          {TICKS.map((at) => {
            // The zone's own edge marks this place.
            if (at % 10 !== 0 && Math.abs(at) <= zone) return null
            const { length, weight } = tickAt(at)
            return (
              <line
                key={at}
                x1={PIVOT.x}
                x2={PIVOT.x}
                // The two at the ends run through the arc and close the stripes
                // off, so there is no corner for two strokes to meet in.
                y1={PIVOT.y - (Math.abs(at) === METER_RANGE_CENTS ? SCALE_FOOT : SCALE_RADIUS)}
                y2={PIVOT.y - SCALE_RADIUS - length}
                stroke="currentColor"
                strokeWidth={weight}
                transform={`rotate(${angleOf(at)} ${PIVOT.x} ${PIVOT.y})`}
              />
            )
          })}
          {LABELS.map((label) => (
            <ScaleFigure key={label.at} value={label.value} {...labelAt(label)} />
          ))}
          <path d={`M 38 140 h 13 M ${WIDTH - 51} 140 h 13 m -6.5 -6.5 v 13`} fill="none" stroke="currentColor" strokeWidth={2.4} />
          {/* In the two lower corners, where the needle never covers them. */}
          <path fillRule="evenodd" fill="currentColor" d={WORDMARK} transform="translate(20 175) scale(0.25)" />
          <text x={WIDTH - 18.4} y={183} textAnchor="end" fontSize={11.5} fontWeight={600} letterSpacing={1.6} fill="currentColor">
            CENTS
          </text>
        </svg>
        <div className={cn("absolute top-0 right-0 bottom-0 left-0 overflow-hidden rounded", WINDOW_CLASS)}>
          <svg viewBox={VIEW_BOX} className={cn(DIAL_CLASS, "overflow-visible")}>
            <defs>
              <linearGradient id="needle-shadow" gradientUnits="userSpaceOnUse" x1={PIVOT.x} x2={PIVOT.x + SHADOW} spreadMethod="reflect">
                {SHADOW_STOPS}
              </linearGradient>
              <radialGradient id="needle-shadow-end" gradientUnits="userSpaceOnUse" cx={PIVOT.x} cy={NEEDLE_TOP} r={SHADOW}>
                {SHADOW_STOPS}
              </radialGradient>
            </defs>
            {/* The shadow is shifted outside the rotation, so it falls straight
                down wherever the needle points. Its softness is in its fill,
                because Safari ignores a blur on part of a drawing. */}
            <g data-testid="needle-shadow" transform="translate(0 9)" className="forced-colors:hidden">
              <g className={NEEDLE_CLASS} style={needleStyle}>
                <path d={`M ${PIVOT.x - SHADOW} ${NEEDLE_TOP} h ${SHADOW * 2} V ${FOOT} h ${-SHADOW * 2} Z`} fill="url(#needle-shadow)" />
                <path d={`M ${PIVOT.x - SHADOW} ${NEEDLE_TOP} a ${SHADOW} ${SHADOW} 0 0 1 ${SHADOW * 2} 0 Z`} fill="url(#needle-shadow-end)" />
              </g>
            </g>
            <path data-testid="needle" d={needle(1, 2.2)} className={cn(NEEDLE_CLASS, "fill-panel-red")} style={needleStyle} />
            {/* The light along the top of a round needle. */}
            <path d={needle(0.35, 0.7)} fill="#fff" opacity={0.28} className={cn(NEEDLE_CLASS, "forced-colors:hidden")} style={needleStyle} />
          </svg>
          <span className="meter-cover" />
        </div>
      </div>
      {/* Three equal columns, so the middle one is centred under the needle
          although the words either side of it differ in length. */}
      <div className="grid grid-cols-3 px-2 pt-2.5 text-base font-semibold">
        {LAMPS.map(({ status, label, tone }) => (
          <span key={status} className="flex items-center gap-3 narrow:gap-2 first:justify-self-start last:justify-self-end [&:nth-child(2)]:justify-self-center">
            <span className="lamp" data-tone={tone} data-lit={tuningStatus === status} />
            <span className="ink">{label}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

import { cn } from "@/lib/utils"
import { inTuneWindow, METER_RANGE_CENTS } from "@/utils/note-utils"

// The dial, in SVG units. The needle turns on a pivot below the window.
const WIDTH = 340
const HEIGHT = 200
const PIVOT = { x: WIDTH / 2, y: 220 }
const SCALE_RADIUS = 164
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

const MAJOR_TICK = 11
const MINOR_TICK = 6

/** The scale's arc and the tick at each end of it, in one line: drawn apart,
    they left a notch in the corner where they met. */
const SCALE = (() => {
  const [first, last] = [-METER_RANGE_CENTS, METER_RANGE_CENTS].map((at) => pointAt(at, SCALE_RADIUS + MAJOR_TICK))
  const curve = arc(-METER_RANGE_CENTS, METER_RANGE_CENTS, SCALE_RADIUS).replace("M", "L")
  return `M ${first.x.toFixed(3)} ${first.y.toFixed(3)} ${curve} L ${last.x.toFixed(3)} ${last.y.toFixed(3)}`
})()

/** Every five cents between the two ends. */
const TICKS = Array.from({ length: 19 }, (_, index) => 5 - METER_RANGE_CENTS + index * 5)
const LABELS = [-50, -30, -10, 10, 30, 50]

/** In dial units, so a smaller meter needs larger print. */
const SCALE_PRINT = "text-[15px] narrow:text-[17px]"

const LAMPS = [
  { status: "flat", label: "Flat", tone: "red" },
  { status: "in-tune", label: "In tune", tone: "green" },
  { status: "sharp", label: "Sharp", tone: "red" },
] as const

/** Pointing straight up, and tapering towards the scale. */
const NEEDLE = `M ${PIVOT.x - 2} ${PIVOT.y} L ${PIVOT.x - 0.9} ${PIVOT.y - SCALE_RADIUS - 14} h 1.8 L ${PIVOT.x + 2} ${PIVOT.y} Z`
const NEEDLE_CLASS = "transition-transform duration-150 ease-out motion-reduce:transition-none"

const VIEW_BOX = `0 0 ${WIDTH} ${HEIGHT}`
const DIAL_CLASS = "block w-full [grid-area:1/1] short:max-h-[max(8rem,calc(100vh-12rem))]"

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
      <div className="dial grid flex-1 grid-cols-1 items-end text-dial-print" data-lit={isReading}>
        {/* The card's print and what moves over it, in two drawings of one size,
            because only the print is masked like ink. The mask lifts the print
            over anything without a position, hence "relative" on the needle. */}
        <svg viewBox={VIEW_BOX} className={cn(DIAL_CLASS, "ink")}>
          <path
            data-testid="in-tune-zone"
            d={arc(-zone, zone, SCALE_RADIUS + MAJOR_TICK / 2)}
            fill="none"
            strokeWidth={MAJOR_TICK}
            className="stroke-panel-green"
          />
          <path data-testid="scale" d={SCALE} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="miter" />
          {TICKS.map((at) => {
            const isMajor = at % 10 === 0
            // The zone's own edge marks this place.
            if (!isMajor && Math.abs(at) <= zone) return null
            return (
              <line
                key={at}
                x1={PIVOT.x}
                x2={PIVOT.x}
                y1={PIVOT.y - SCALE_RADIUS}
                y2={PIVOT.y - SCALE_RADIUS - (isMajor ? MAJOR_TICK : MINOR_TICK)}
                stroke="currentColor"
                strokeWidth={isMajor ? 2 : 1.2}
                transform={`rotate(${angleOf(at)} ${PIVOT.x} ${PIVOT.y})`}
              />
            )
          })}
          {LABELS.map((at) => {
            // Further out towards the ends, where a number lies beside its tick.
            const { x, y } = pointAt(at, SCALE_RADIUS + 21 + Math.abs(at) / 6)
            return (
              <text key={at} x={x} y={y + 5} textAnchor="middle" fontWeight={600} fill="currentColor" className={SCALE_PRINT}>
                {Math.abs(at)}
              </text>
            )
          })}
          <text x={52} y={152} textAnchor="middle" fontSize={24} fontWeight={500} fill="currentColor">
            −
          </text>
          <text x={WIDTH - 52} y={152} textAnchor="middle" fontSize={24} fontWeight={500} fill="currentColor">
            +
          </text>
          <text x={WIDTH - 14} y={HEIGHT - 12} textAnchor="end" fontWeight={600} fill="currentColor" className={SCALE_PRINT}>
            Cents
          </text>
        </svg>
        <svg viewBox={VIEW_BOX} className={cn(DIAL_CLASS, "relative")}>
          <defs>
            <radialGradient id="meter-hub" cx="0.5" cy="0.12" r="0.5">
              <stop stopColor="var(--band-light)" />
              <stop offset="1" stopColor="var(--band)" />
            </radialGradient>
            <linearGradient id="meter-hub-rim" x2="0" y2="0.2">
              <stop stopColor="var(--band-print)" stopOpacity="0.75" />
              <stop offset="1" stopColor="var(--band-print)" stopOpacity="0.1" />
            </linearGradient>
          </defs>
          {/* The shadow is shifted outside the rotation, so it falls straight
              down wherever the needle points, and spreads a little either side. */}
          <g transform="translate(0 7)" fill="currentColor" stroke="currentColor" strokeLinejoin="round" className="forced-colors:hidden">
            <path d={NEEDLE} strokeWidth={8} opacity={0.08} className={NEEDLE_CLASS} style={needleStyle} />
            <path d={NEEDLE} strokeWidth={3.5} opacity={0.16} className={NEEDLE_CLASS} style={needleStyle} />
          </g>
          <path data-testid="needle" d={NEEDLE} className={cn(NEEDLE_CLASS, "fill-panel-red")} style={needleStyle} />
          <circle cx={PIVOT.x} cy={PIVOT.y} r={34} fill="url(#meter-hub)" />
          <circle cx={PIVOT.x} cy={PIVOT.y} r={32.5} fill="none" strokeWidth={1.5} stroke="url(#meter-hub-rim)" />
        </svg>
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

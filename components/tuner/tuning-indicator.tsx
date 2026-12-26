import { cn } from "@/lib/utils"
import { IN_TUNE_CENTS, METER_RANGE_CENTS } from "@/utils/note-utils"

// The dial, in SVG units. The needle turns on a pivot below the window.
const WIDTH = 340
const HEIGHT = 186
const PIVOT = { x: WIDTH / 2, y: 206 }
const SCALE_RADIUS = 150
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

const TICKS = Array.from({ length: 21 }, (_, index) => -METER_RANGE_CENTS + index * 5)
const LABELS = [-50, -30, -10, 10, 30, 50]

const LAMPS = [
  { status: "flat", label: "Flat", tone: "red" },
  { status: "in-tune", label: "In tune", tone: "green" },
  { status: "sharp", label: "Sharp", tone: "red" },
] as const

/** Pointing straight up, and tapering towards the scale. */
const NEEDLE = `M ${PIVOT.x - 2} ${PIVOT.y} L ${PIVOT.x - 0.9} ${PIVOT.y - SCALE_RADIUS - 14} h 1.8 L ${PIVOT.x + 2} ${PIVOT.y} Z`
const NEEDLE_CLASS = "transition-transform duration-150 ease-out motion-reduce:transition-none"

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
  const clampedCents = Math.min(Math.max(cents, -METER_RANGE_CENTS), METER_RANGE_CENTS)
  const needleStyle = {
    transform: `rotate(${isReading ? angleOf(clampedCents) : 0}deg)`,
    transformOrigin: `${PIVOT.x}px ${PIVOT.y}px`,
  }

  return (
    <div className="bezel p-2.5" aria-hidden="true">
      <div className="dial text-dial-print" data-lit={isReading}>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block w-full">
          <path
            data-testid="in-tune-zone"
            d={arc(-IN_TUNE_CENTS, IN_TUNE_CENTS, SCALE_RADIUS + 5)}
            fill="none"
            strokeWidth={10}
            className="stroke-panel-green"
          />
          <path
            d={arc(-METER_RANGE_CENTS, METER_RANGE_CENTS, SCALE_RADIUS)}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          />
          {TICKS.map((at) => {
            const isMajor = at % 10 === 0
            return (
              <line
                key={at}
                x1={PIVOT.x}
                x2={PIVOT.x}
                y1={PIVOT.y - SCALE_RADIUS}
                y2={PIVOT.y - SCALE_RADIUS - (isMajor ? 11 : 6)}
                stroke="currentColor"
                strokeWidth={isMajor ? 2 : 1.2}
                transform={`rotate(${angleOf(at)} ${PIVOT.x} ${PIVOT.y})`}
              />
            )
          })}
          {LABELS.map((at) => {
            const { x, y } = pointAt(at, SCALE_RADIUS + 23)
            return (
              <text key={at} x={x} y={y + 4} textAnchor="middle" fontSize={13} fontWeight={600} fill="currentColor">
                {Math.abs(at)}
              </text>
            )
          })}
          <text x={52} y={140} textAnchor="middle" fontSize={26} fontWeight={600} fill="currentColor">
            −
          </text>
          <text x={WIDTH - 52} y={140} textAnchor="middle" fontSize={26} fontWeight={600} fill="currentColor">
            +
          </text>
          <text x={WIDTH - 14} y={HEIGHT - 12} textAnchor="end" fontSize={14} fontWeight={600} fill="currentColor">
            Cents
          </text>
          {/* The shadow is shifted outside the rotation, so it falls the same
              way wherever the needle points. */}
          <g transform="translate(5 4)" opacity={0.22} className="forced-colors:hidden">
            <path d={NEEDLE} fill="currentColor" className={NEEDLE_CLASS} style={needleStyle} />
          </g>
          <path data-testid="needle" d={NEEDLE} className={cn(NEEDLE_CLASS, "fill-panel-red")} style={needleStyle} />
          <circle cx={PIVOT.x} cy={PIVOT.y} r={34} className="fill-band" />
          <circle cx={PIVOT.x} cy={PIVOT.y} r={32.5} fill="none" strokeWidth={1.5} opacity={0.3} className="stroke-band-print" />
        </svg>
      </div>
      <div className="flex justify-between px-2 pt-2.5 pb-0.5 text-base font-semibold">
        {LAMPS.map(({ status, label, tone }) => (
          <span key={status} className="flex items-center gap-2.5">
            <span className="lamp" data-tone={tone} data-lit={tuningStatus === status} />
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}

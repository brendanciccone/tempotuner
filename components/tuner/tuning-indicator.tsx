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

const TICKS = Array.from({ length: 21 }, (_, index) => -METER_RANGE_CENTS + index * 5)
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
      <div className="dial flex flex-1 flex-col justify-end text-dial-print" data-lit={isReading}>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block w-full shrink-0 short:max-h-[max(8rem,calc(100vh-12rem))]">
          <defs>
            <radialGradient id="meter-hub" cx="0.4" cy="0.12" r="0.5">
              <stop stopColor="var(--band-light)" />
              <stop offset="1" stopColor="var(--band)" />
            </radialGradient>
          </defs>
          <path
            data-testid="in-tune-zone"
            d={arc(-zone, zone, SCALE_RADIUS + 5)}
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
              <text key={at} x={x} y={y + 5} textAnchor="middle" fontWeight={600} fill="currentColor" className={SCALE_PRINT}>
                {Math.abs(at)}
              </text>
            )
          })}
          <text x={52} y={152} textAnchor="middle" fontSize={26} fontWeight={600} fill="currentColor">
            −
          </text>
          <text x={WIDTH - 52} y={152} textAnchor="middle" fontSize={26} fontWeight={600} fill="currentColor">
            +
          </text>
          <text x={WIDTH - 14} y={HEIGHT - 12} textAnchor="end" fontWeight={600} fill="currentColor" className={SCALE_PRINT}>
            Cents
          </text>
          {/* The shadow is shifted outside the rotation, so it falls the same
              way wherever the needle points. */}
          <g transform="translate(5 4)" opacity={0.22} className="forced-colors:hidden">
            <path d={NEEDLE} fill="currentColor" className={NEEDLE_CLASS} style={needleStyle} />
          </g>
          <path data-testid="needle" d={NEEDLE} className={cn(NEEDLE_CLASS, "fill-panel-red")} style={needleStyle} />
          <circle cx={PIVOT.x} cy={PIVOT.y} r={34} fill="url(#meter-hub)" />
          <circle cx={PIVOT.x} cy={PIVOT.y} r={32.5} fill="none" strokeWidth={1.5} opacity={0.3} className="stroke-band-print" />
        </svg>
      </div>
      {/* Three equal columns, so the middle one is centred under the needle
          although the words either side of it differ in length. */}
      <div className="grid grid-cols-3 px-2 pt-2.5 text-base font-semibold">
        {LAMPS.map(({ status, label, tone }) => (
          <span key={status} className="flex items-center gap-3 narrow:gap-2 first:justify-self-start last:justify-self-end [&:nth-child(2)]:justify-self-center">
            <span className="lamp" data-tone={tone} data-lit={tuningStatus === status} />
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}

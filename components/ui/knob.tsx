import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react"

/** Full travel, in degrees either side of straight up. */
const SWEEP = 135
/** Drag distance for one step. Up or right turns the knob up. */
const PIXELS_PER_STEP = 2
const PAGE_STEP = 10

const RADIUS = 60

// The knob's picture (art/render.py). Turned by one flute it looks the same
// again, so a strip of six steps from one flute to the next covers every angle.
const FLUTE_DEGREES = 360 / 40
const FRAMES = 6

/** How far the cap is drawn above the middle of the dial (.knob-cap), as a part
    of the way out to the ticks: it stands off the panel, seen from in front. */
const LIFT = 0.067

/** Turned about its own middle, the painted line would pass beside its tick. */
const aimAt = (angle: number) => {
  const radians = (angle * Math.PI) / 180
  return (Math.atan2(Math.sin(radians), Math.cos(radians) - LIFT) * 180) / Math.PI
}

const frameAt = (angle: number) => {
  const turned = ((angle % FLUTE_DEGREES) + FLUTE_DEGREES) % FLUTE_DEGREES
  return Math.round((turned / FLUTE_DEGREES) * FRAMES) % FRAMES
}

interface KnobProps {
  value: number
  /** Has to be below `max`: the dial's angles divide by the range. */
  min: number
  max: number
  onValueChange: (value: number) => void
  /** Values printed around the dial. */
  marks: readonly number[]
  /** Unmarked tick spacing. */
  tickStep: number
  "aria-label": string
  "aria-valuetext"?: string
}

/**
 * A rotary control over whole numbers, with the ARIA slider keyboard pattern.
 * Dragging is relative, as in audio plugins: only the distance counts, so
 * touching the knob never makes the value jump.
 */
export const Knob = ({
  value,
  min,
  max,
  onValueChange,
  marks,
  tickStep,
  ...aria
}: KnobProps) => {
  const dragRef = useRef<{ pointerId: number; x: number; y: number; value: number } | null>(null)

  const angleOf = (at: number) => -SWEEP + ((at - min) / (max - min)) * SWEEP * 2
  const change = (next: number) => {
    const clamped = Math.min(max, Math.max(min, next))
    if (clamped !== value) onValueChange(clamped)
  }

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || dragRef.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.focus({ preventScroll: true })
    dragRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, value }
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const travel = e.clientX - drag.x + (drag.y - e.clientY)
    const target = drag.value + Math.round(travel / PIXELS_PER_STEP)
    const reached = Math.min(max, Math.max(min, target))
    // Travel past an end is dropped, so turning back answers at once.
    if (reached !== target) dragRef.current = { ...drag, x: e.clientX, y: e.clientY, value: reached }
    change(reached)
  }

  // Also runs on pointercancel, and on any other loss of the capture.
  const handleRelease = (e: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const targets: Partial<Record<string, number>> = {
      ArrowUp: value + 1,
      ArrowRight: value + 1,
      ArrowDown: value - 1,
      ArrowLeft: value - 1,
      PageUp: value + PAGE_STEP,
      PageDown: value - PAGE_STEP,
      Home: min,
      End: max,
    }
    const next = targets[e.key]
    if (next === undefined || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    change(next)
  }

  const ticks: number[] = []
  for (let at = min; at <= max; at += tickStep) ticks.push(at)

  return (
    // Safari starts to highlight text from a press here, though none can be selected,
    // and marks the whole page as the knob turns. This stops the press giving the
    // knob the focus too, so it takes that for itself.
    <div className="relative h-48 w-48 shrink-0 select-none narrow:h-36 narrow:w-36" onMouseDown={(e) => e.preventDefault()}>
      {/* Wider than the box, because a mask cuts off whatever sticks out of the drawing. */}
      <svg viewBox="-110 -94 220 188" aria-hidden="true" className="ink absolute top-0 -left-[8.5%] h-full w-[117%] text-print">
        {ticks.map((at) => {
          const isMark = marks.includes(at)
          return (
            <line
              key={at}
              x1={0}
              x2={0}
              y1={-RADIUS}
              y2={-RADIUS - (isMark ? 9 : 5)}
              stroke="currentColor"
              strokeWidth={isMark ? 2.5 : 1.5}
              transform={`rotate(${angleOf(at)})`}
            />
          )
        })}
        {marks.map((at) => {
          const radians = (angleOf(at) * Math.PI) / 180
          const [x, y] = [Math.sin(radians), -Math.cos(radians)]
          // At the sides a number hangs from its near edge, so two and three
          // digits sit equally far from their ticks.
          const isAtSide = Math.abs(x) > 0.5
          return (
            <text
              key={at}
              x={x * (RADIUS + (isAtSide ? 15 : 23))}
              y={y * (RADIUS + (isAtSide ? 15 : 19)) + 4.5}
              textAnchor={isAtSide ? (x < 0 ? "end" : "start") : "middle"}
              fontSize={13}
              fontWeight={600}
              fill="currentColor"
            >
              {at}
            </text>
          )
        })}
      </svg>
      <div
        role="slider"
        tabIndex={0}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        {...aria}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handleRelease}
        onLostPointerCapture={handleRelease}
        onKeyDown={handleKeyDown}
        style={{ "--frame": frameAt(aimAt(angleOf(value))) } as CSSProperties}
        className="knob absolute inset-10 narrow:inset-[31px] cursor-grab touch-none select-none active:cursor-grabbing"
      >
        <div data-testid="knob-cap" className="knob-cap h-full w-full" style={{ transform: `rotate(${aimAt(angleOf(value))}deg)` }}>
          <span className="knob-pointer" />
        </div>
      </div>
    </div>
  )
}

import { useRef, type KeyboardEvent, type PointerEvent } from "react"
import { cn } from "@/lib/utils"

/** Full travel, in degrees either side of straight up. */
const SWEEP = 135
/** Drag distance for one step. Up or right turns the knob up. */
const PIXELS_PER_STEP = 2
const PAGE_STEP = 10

const RADIUS = 60

interface KnobProps {
  value: number
  min: number
  max: number
  onValueChange: (value: number) => void
  /** Values printed around the dial. */
  marks: readonly number[]
  /** Unmarked tick spacing. */
  tickStep: number
  "aria-label": string
  "aria-valuetext"?: string
  className?: string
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
  className,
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
    dragRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, value }
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const travel = e.clientX - drag.x + (drag.y - e.clientY)
    change(drag.value + Math.round(travel / PIXELS_PER_STEP))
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
    <div className={cn("relative aspect-square w-44", className)}>
      <svg viewBox="-94 -94 188 188" aria-hidden="true" className="absolute inset-0 text-print">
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
          return (
            <text
              key={at}
              x={Math.sin(radians) * (RADIUS + 23)}
              y={-Math.cos(radians) * (RADIUS + 19) + 4.5}
              textAnchor="middle"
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
        className="knob absolute inset-[21%] cursor-grab touch-none rounded-full select-none active:cursor-grabbing"
      >
        <div data-testid="knob-cap" className="knob-cap h-full w-full" style={{ transform: `rotate(${angleOf(value)}deg)` }}>
          <span className="absolute top-[3%] left-1/2 block h-[38%] w-1.5 -translate-x-1/2 rounded-sm bg-plate-light forced-colors:bg-[CanvasText]" />
        </div>
      </div>
    </div>
  )
}

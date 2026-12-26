import type { ClicksPerBeat } from "@/utils/metronome-timing"

// In pixels at the size it is drawn.
const HEAD = { rx: 3.3, ry: 2.4, y: 17 }
const STEM = 1.4
const BEAM = 2.1
const BEAM_PITCH = 3.8
/** Room between one note and the next, by the number of notes. */
const PITCH: Record<ClicksPerBeat, number> = { 1: 0, 2: 12, 3: 9.6, 4: 7.9 }
const FLAG_WIDTH = 5

interface BeatNotesProps {
  clicks: ClicksPerBeat
  /** In 6/8 and its relatives the beat is an eighth, so everything halves. */
  isEighthBeat: boolean
}

/**
 * One beat in music notation, split into its clicks: a quarter, two eighths, a
 * triplet or four sixteenths, and one beam more where the beat is an eighth.
 */
export const BeatNotes = ({ clicks, isEighthBeat }: BeatNotesProps) => {
  const beams = [0, 1, 1, 2][clicks - 1] + (isEighthBeat ? 1 : 0)
  const stems = Array.from({ length: clicks }, (_, index) => index * PITCH[clicks] + HEAD.rx * 2 - STEM / 2)
  const isTriplet = clicks === 3
  const isFlagged = clicks === 1 && beams > 0
  const width = stems[clicks - 1] + STEM / 2 + (isFlagged ? FLAG_WIDTH : 0)
  // A third beam gets a longer stem to sit on, not a tighter fit.
  const stemTop = 2 - Math.max(0, beams - 2) * BEAM_PITCH
  const top = isTriplet ? stemTop - 12 : stemTop - 0.5
  const height = 20 - top

  return (
    <svg
      viewBox={`0 ${top} ${width} ${height}`}
      width={width}
      height={height}
      aria-hidden="true"
      className="shrink-0 overflow-visible fill-current"
    >
      {stems.map((x) => (
        <g key={x}>
          <ellipse
            cx={x + STEM / 2 - HEAD.rx}
            cy={HEAD.y}
            rx={HEAD.rx}
            ry={HEAD.ry}
            transform={`rotate(-18 ${x + STEM / 2 - HEAD.rx} ${HEAD.y})`}
          />
          <rect x={x - STEM / 2} y={stemTop} width={STEM} height={HEAD.y - stemTop - 1} />
        </g>
      ))}
      {isFlagged && <path d={`M${stems[0]} 2c.4 3.2 5.2 4.2 4 9.6-.1-2.8-2-4.4-4-5z`} />}
      {clicks > 1 &&
        Array.from({ length: beams }, (_, index) => (
          <rect
            key={index}
            x={stems[0] - STEM / 2}
            y={stemTop + index * BEAM_PITCH}
            width={stems[clicks - 1] - stems[0] + STEM}
            height={BEAM}
          />
        ))}
      {isTriplet && (
        <text x={(stems[0] + stems[2]) / 2} y={stemTop - 2.5} textAnchor="middle" fontSize={13} fontWeight={600}>
          3
        </text>
      )}
    </svg>
  )
}

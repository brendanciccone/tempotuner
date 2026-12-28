import type * as React from "react"

import { cn } from "@/lib/utils"
import { accentForBeat } from "@/utils/metronome-timing"

interface BeatIndicatorProps {
  beatsPerMeasure: number
  /**
   * Zero-based index of the beat currently sounding. Negative means nothing is
   * sounding yet: the gap between pressing start and the first click.
   */
  currentBeat: number
  isPlaying: boolean
  isCompoundMeter: boolean
}

/**
 * The measure as a row of drum machine step keys, one per beat. Cap colours
 * mark the accents, so the grouping of 6/8 reads before anything plays; the
 * lamp above the sounding beat lights and its key goes down.
 */
export const BeatIndicator = ({
  beatsPerMeasure,
  currentBeat,
  isPlaying,
  isCompoundMeter,
}: BeatIndicatorProps): React.JSX.Element => {
  const isCrowded = beatsPerMeasure > 9
  const beats = Array.from({ length: Math.max(0, beatsPerMeasure) }, (_, index) => index)

  return (
    <div>
      {/* Hidden from assistive tech on purpose: a live region here would
          announce a new beat several times a second. The line below says the
          same once. */}
      <div data-testid="beat-row" className={cn("flex", isCrowded ? "gap-1" : "gap-1.5")} aria-hidden="true">
        {beats.map((index) => {
          const isCurrent = isPlaying && index === currentBeat
          return (
            <div key={index} className="flex min-w-0 flex-1 flex-col items-center gap-2">
              <span className="lamp" data-lit={isCurrent} />
              <div
                data-testid="beat-cell"
                data-accent={accentForBeat(index, isCompoundMeter)}
                data-lit={isCurrent}
                className={cn(
                  "step flex h-10 w-full items-center justify-center font-semibold tabular-nums",
                  isCrowded ? "text-sm tracking-tight narrow:text-[0.6875rem]" : "text-base",
                )}
              >
                <span className="ink">{index + 1}</span>
              </div>
            </div>
          )
        })}
      </div>
      <span className="sr-only">
        {beatsPerMeasure} beats per measure
        {isCompoundMeter ? ", accented in groups of three" : ""}
      </span>
    </div>
  )
}

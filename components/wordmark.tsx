import { cn } from "@/lib/utils"

const LETTERS =
  "M0 0h50v5h-34v27h-6V5h-10zM20 19c0-6 4-10 10-10h10c6 0 10 4 10 10v4h-24c0 2.4 1.6 4 4 4h18v5h-18c-6 0-10-4-10-10zM30 14c-2.4 0-4 1.6-4 4h18c0-2.4-1.6-4-4-4zM54 19c0-6 4-10 10-10h24c6 0 10 4 10 10v13h-6v-13.5c0-2.7-1.8-4.5-4.5-4.5h-4c-2.7 0-4.5 1.8-4.5 4.5v13.5h-6v-13.5c0-2.7-1.8-4.5-4.5-4.5h-4c-2.7 0-4.5 1.8-4.5 4.5v13.5h-6zM102 19c0-6 4-10 10-10h10c6 0 10 4 10 10v3c0 6-4 10-10 10h-14v7h-6zM112.5 14c-2.7 0-4.5 1.8-4.5 4.5v4c0 2.7 1.8 4.5 4.5 4.5h9c2.7 0 4.5-1.8 4.5-4.5v-4c0-2.7-1.8-4.5-4.5-4.5zM136 19c0-6 4-10 10-10h10c6 0 10 4 10 10v3c0 6-4 10-10 10h-10c-6 0-10-4-10-10zM146.5 14c-2.7 0-4.5 1.8-4.5 4.5v4c0 2.7 1.8 4.5 4.5 4.5h9c2.7 0 4.5-1.8 4.5-4.5v-4c0-2.7-1.8-4.5-4.5-4.5zM162 0h50v5h-34v27h-6V5h-10zM184 9h6v13.5c0 2.7 1.8 4.5 4.5 4.5h9c2.7 0 4.5-1.8 4.5-4.5v-3.5c0-6 4-10 10-10h10c6 0 10 4 10 10v13h-6v-13.5c0-2.7-1.8-4.5-4.5-4.5h-9c-2.7 0-4.5 1.8-4.5 4.5v3.5c0 6-4 10-10 10h-10c-6 0-10-4-10-10zM242 19c0-6 4-10 10-10h10c6 0 10 4 10 10v4h-24c0 2.4 1.6 4 4 4h18v5h-18c-6 0-10-4-10-10zM252 14c-2.4 0-4 1.6-4 4h18c0-2.4-1.6-4-4-4zM276 19c0-6 4-10 10-10h7v5h-6.5c-2.7 0-4.5 1.8-4.5 4.5v13.5h-6z"

/**
 * The name as printed on the header band. Its own lettering, drawn on a unit
 * grid: 6-unit stems, 5-unit bars, 32 units from the baseline to the top of the
 * T. Each T bar roofs over its neighbours, and the u and n are one line. The
 * box ends at the baseline and the p hangs below it, so centring the box
 * centres the letters. Cast letters pinned to the band: the copy underneath is
 * their lower edge, seen from slightly in front like the keys.
 */
export const Wordmark = ({ className }: { className?: string }) => (
  <svg
    viewBox="0 0 293 32"
    preserveAspectRatio="xMinYMin"
    role="img"
    aria-label="TempoTuner"
    className={cn("wordmark block overflow-visible fill-current", className)}
  >
    <path fillRule="evenodd" className="wordmark-edge" transform="translate(0 1.5)" d={LETTERS} />
    <path fillRule="evenodd" d={LETTERS} />
  </svg>
)

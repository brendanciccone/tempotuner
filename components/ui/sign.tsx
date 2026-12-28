/**
 * The + or − on a key. Drawn, because the font sets both signs below the middle
 * of a key and a fallback font would put them somewhere else again.
 */
export const Sign = ({ of }: { of: "plus" | "minus" }) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className="ink h-3 w-3 fill-current">
    <path d={of === "plus" ? "M5 0h2v5h5v2H7v5H5V7H0V5h5z" : "M0 5h12v2H0z"} />
  </svg>
)

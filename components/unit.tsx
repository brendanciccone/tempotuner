import type { ReactNode } from "react"

interface UnitProps {
  /** The name on the header band. */
  badge: ReactNode
  /** Controls beside the badge. */
  controls?: ReactNode
  children: ReactNode
}

/** The case every page sits in: walnut cheeks, header band and faceplate. */
export const Unit = ({ badge, controls, children }: UnitProps) => (
  <div className="unit w-full">
    <header className="band flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div className="font-badge text-xl leading-none sm:text-2xl">{badge}</div>
      {controls}
    </header>
    <div className="stripes" aria-hidden="true" />
    <div className="plate px-4 pt-5 pb-3 sm:px-6 sm:pt-6">
      {children}
      <div className="mt-5 flex justify-between" aria-hidden="true">
        <span className="screw" />
        <span className="screw [--turn:80deg]" />
      </div>
    </div>
  </div>
)

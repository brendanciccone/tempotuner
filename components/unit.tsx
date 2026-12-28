import type { ReactNode } from "react"
import { Wordmark } from "@/components/wordmark"

interface UnitProps {
  /** "h1" where the name is the page's heading. */
  nameTag?: "h1" | "div"
  /** Controls beside the name. */
  controls?: ReactNode
  children: ReactNode
}

/** The case every page sits in: walnut cheeks, header band and faceplate. */
export const Unit = ({ nameTag: NameTag = "div", controls, children }: UnitProps) => (
  <div className="unit w-full">
    <header className="band flex flex-col gap-4 px-4 py-4 sm:min-h-20 sm:flex-row sm:items-center sm:justify-between sm:px-6 short:min-h-0 short:py-2">
      <NameTag>
        {/* The padding is for the tail of the p, which hangs below the drawing. */}
        <span className="ink wordmark -mb-2 block pb-2">
          <Wordmark className="h-6 w-[13.75rem] md:h-8 md:w-[18.3125rem]" />
        </span>
      </NameTag>
      {controls}
    </header>
    <div className="stripes" aria-hidden="true" />
    {/* The bottom padding matches the sides, which puts each screw the same
        distance from both edges of its corner. */}
    <div className="plate px-4 pt-5 pb-4 sm:px-6 sm:pt-6 sm:pb-6 short:pt-4">
      {children}
      <div className="mt-5 flex items-center justify-between gap-5" aria-hidden="true">
        <span className="screw" />
        {/* For the loudspeakers that the tones and the metronome come out of, one
            under each column of the app. */}
        <span className="flex flex-1 gap-6">
          <span className="grille" />
          <span className="grille hidden split:block" />
        </span>
        <span className="screw screw-right" />
      </div>
    </div>
  </div>
)

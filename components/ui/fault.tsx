import type { ReactNode } from "react"

/** Something went wrong: a lit lamp and the message, announced at once. */
export const Fault = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="bezel flex w-full items-start gap-3 px-4.5 py-3">
    <span className="lamp mt-1.5" data-lit="true" aria-hidden="true" />
    <p>{children}</p>
  </div>
)

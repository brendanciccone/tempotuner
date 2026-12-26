import type { ReactNode } from "react"

/** Something went wrong: a lit lamp and the message, announced at once. */
export const Fault = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="flex w-full items-start gap-3 rounded-md bg-band px-4 py-3 text-band-print">
    <span className="lamp mt-1.5" data-lit="true" aria-hidden="true" />
    <p>{children}</p>
  </div>
)

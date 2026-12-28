import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** Something went wrong: a lit lamp and the message, announced at once. */
export const Fault = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div role="alert" className={cn("bezel flex w-full items-start gap-3 px-4.5 py-3", className)}>
    <span className="lamp mt-1.5" data-lit="true" aria-hidden="true" />
    <p className="ink">{children}</p>
  </div>
)

import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

const TONES = {
  red: "bg-panel-red",
  blue: "bg-panel-blue",
  green: "bg-panel-green",
} as const

interface SectionProps {
  title: string
  tone: keyof typeof TONES
  className?: string
  children: ReactNode
}

/** One block of the faceplate, named by a coloured bar as on a hardware synth. */
export const Section = ({ title, tone, className, children }: SectionProps) => (
  <section className={cn("flex min-w-0 flex-col", className)}>
    <h2
      className={cn(
        "inlay rounded-sm px-3 py-0.5 text-center text-sm font-semibold text-band-print forced-colors:text-[Canvas]",
        TONES[tone],
      )}
    >
      {title}
    </h2>
    <div className="flex-1 pt-4">{children}</div>
  </section>
)

import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

const TONES = {
  red: "inlay-red bg-panel-red forced-colors:text-[Canvas]",
  blue: "inlay-blue bg-panel-blue forced-colors:text-[Canvas]",
  green: "inlay-green bg-panel-green forced-colors:bg-[CanvasText] forced-colors:text-[Canvas]",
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
        "inlay rounded-sm px-3 pb-0.5 text-center text-sm leading-4 font-semibold tracking-[0.02em] text-band-print",
        TONES[tone],
      )}
    >
      <span className="ink">{title}</span>
    </h2>
    <div className="flex flex-1 flex-col pt-4">{children}</div>
  </section>
)

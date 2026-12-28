import { useRef, useState, type KeyboardEvent } from "react"
import TapTempo from "@/components/tap-tempo"
import Tuner from "@/components/tuner"
import { Unit } from "@/components/unit"
import { cn } from "@/lib/utils"

type TabId = "tuner" | "tempo"
const TABS: readonly { id: TabId; label: string }[] = [
  { id: "tuner", label: "Tuner" },
  { id: "tempo", label: "Tempo" },
]

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("tuner")
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    tuner: null,
    tempo: null,
  })

  // WAI-ARIA tabs keyboard pattern (manual activation, horizontal orientation):
  // ArrowLeft/ArrowRight + Home/End move focus only. The user activates with Enter
  // or Space (handled natively by <button>). Manual activation avoids re-prompting
  // for mic permission on every arrow press (switching tabs unmounts the Tuner).
  // ArrowUp/ArrowDown are intentionally NOT handled — for a horizontal tablist the
  // APG specifies leaving them alone so they retain native page-scroll behavior.
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: TabId) => {
    const currentIndex = TABS.findIndex((tab) => tab.id === current)
    let nextIndex: number | null = null

    switch (event.key) {
      case "ArrowRight":
        nextIndex = (currentIndex + 1) % TABS.length
        break
      case "ArrowLeft":
        nextIndex = (currentIndex - 1 + TABS.length) % TABS.length
        break
      case "Home":
        nextIndex = 0
        break
      case "End":
        nextIndex = TABS.length - 1
        break
    }

    if (nextIndex === null) return
    event.preventDefault()
    // Move focus only; do NOT change activeTab. Enter/Space on the focused tab
    // will fire its onClick and switch panels.
    tabRefs.current[TABS[nextIndex].id]?.focus()
  }

  const tabs = (
    <div role="tablist" aria-label="Tool selection" className="flex gap-3">
      {TABS.map(({ id, label }) => {
        const isActive = activeTab === id
        return (
          <button
            key={id}
            ref={(el) => {
              tabRefs.current[id] = el
            }}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={isActive}
            aria-controls={`panel-${id}`}
            tabIndex={isActive ? 0 : -1}
            onClick={() => setActiveTab(id)}
            onKeyDown={(e) => handleTabKeyDown(e, id)}
            className={cn(
              "key key-dark flex h-12 flex-1 cursor-pointer items-center justify-center gap-3 text-lg font-semibold sm:w-32 sm:flex-none",
              isActive && "key-down",
            )}
          >
            <span className="lamp" data-lit={isActive} aria-hidden="true" />
            <span className="ink">{label}</span>
          </button>
        )
      })}
    </div>
  )

  return (
    <main className="mx-auto w-full max-w-4xl px-2 py-4 sm:px-6 sm:py-10 short:px-2 short:pt-2">
      <Unit nameTag="h1" controls={tabs}>
        <div role="tabpanel" id="panel-tuner" aria-labelledby="tab-tuner" hidden={activeTab !== "tuner"}>
          {activeTab === "tuner" && <Tuner />}
        </div>
        <div role="tabpanel" id="panel-tempo" aria-labelledby="tab-tempo" hidden={activeTab !== "tempo"}>
          {activeTab === "tempo" && <TapTempo />}
        </div>
      </Unit>
      <footer className="mt-4 flex justify-center">
        <a href="/privacy/" className="text-link px-2 py-2">
          Privacy
        </a>
      </footer>
    </main>
  )
}

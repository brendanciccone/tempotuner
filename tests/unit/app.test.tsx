import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import App from "@/components/app"

vi.mock("@/components/tuner", () => ({ default: () => <p>The tuner</p> }))
vi.mock("@/components/tap-tempo", () => ({ default: () => <p>The metronome</p> }))

afterEach(cleanup)

const tab = (name: string) => screen.getByRole("tab", { name })

describe("App tabs", () => {
  // Moving the focus must not switch: opening the tuner asks for the microphone.
  it.each([
    ["ArrowRight", "Tuner", "Tempo"],
    ["ArrowRight", "Tempo", "Tuner"],
    ["ArrowLeft", "Tuner", "Tempo"],
    ["ArrowLeft", "Tempo", "Tuner"],
    ["Home", "Tempo", "Tuner"],
    ["End", "Tuner", "Tempo"],
  ])("%s on %s moves the focus to %s without opening it", (key, from, to) => {
    render(<App />)
    tab(from).focus()
    fireEvent.keyDown(tab(from), { key })
    expect(document.activeElement).toBe(tab(to))
    expect(tab("Tuner").getAttribute("aria-selected")).toBe("true")
  })

  it("opens the pressed tab and closes the other", () => {
    render(<App />)
    fireEvent.click(tab("Tempo"))
    expect(screen.getByRole("tabpanel", { name: "Tempo" }).textContent).toBe("The metronome")
    expect(screen.queryByText("The tuner")).toBeNull()
    expect(tab("Tempo").tabIndex).toBe(0)
    expect(tab("Tuner").tabIndex).toBe(-1)
  })
})

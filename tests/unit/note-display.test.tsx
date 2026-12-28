import { cleanup, render, screen } from "@testing-library/react"
import type { ReactElement } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { NoteDisplay } from "@/components/tuner/note-display"
import { SegmentDisplay, SmallReadout } from "@/components/ui/segment-display"
import { readSegments } from "@/tests/helpers/read-segments"
import { NOTES_FLAT, NOTES_SHARP } from "@/utils/note-utils"

afterEach(cleanup)

const litShape = (value: string): string => {
  const { container } = render(<SegmentDisplay value={value} />)
  return [...container.querySelectorAll(".segments-lit polygon")].map((p) => p.getAttribute("points")).join("|")
}

describe("segment display", () => {
  it("draws every digit and note letter differently", () => {
    // B against 8 and D against 0 are the pairs seven segments cannot tell apart.
    const characters = [..."0123456789ABCDEFG-"]
    const shapes = characters.map(litShape)
    expect(shapes.every((shape) => shape.length > 0)).toBe(true)
    expect(new Set(shapes).size).toBe(characters.length)
  })
})

describe("small readout", () => {
  const show = (readout: ReactElement) => {
    const { container } = render(readout)
    const reading = readSegments(container)
    const box = container.querySelector("svg")?.getAttribute("viewBox")
    cleanup()
    return { ...reading, box }
  }

  it("lights the number it is given", () => {
    for (const value of [0, 1.2, 27.5, 82.4, 110, 345.6, 987.8, 4186]) {
      expect(show(<SmallReadout value={value} digits={4} decimals={1} />).text).toBe(value.toFixed(1))
    }
  })

  it("lights a plus, a minus and, at zero, neither", () => {
    const signed = (cents: number) => show(<SmallReadout value={cents} digits={2} isSigned />).text
    expect([12, 8, 0, -8, -50].map(signed)).toEqual(["+12", "+08", "00", "-08", "-50"])
  })

  it("keeps every digit in its place as the reading grows", () => {
    // The reading is live, so a digit that came and went would move the rest.
    const [low, high] = [27.5, 4186].map((value) => show(<SmallReadout value={value} digits={4} decimals={1} />))
    expect(low.box).toBe(high.box)
    // From the right: the tenths, the point, the units and the tens.
    expect(low.at.slice(-4)).toEqual(high.at.slice(-4))
  })

  it("gives the point room between its digits", () => {
    // Squeezed into the gap between two digits it ran into the one before it.
    const { at } = show(<SmallReadout value={82.4} digits={4} decimals={1} />)
    const [units, tenths] = [at[1], at[3]]
    expect(tenths - units).toBeGreaterThan(at[1] - at[0])
  })

  it("does not shrink when there is little room", () => {
    // With the text enlarged on a phone, the A4 digits shrank to nothing.
    const { container } = render(<SmallReadout value={440} digits={3} decimals={1} />)
    expect(container.firstElementChild).toHaveClass("shrink-0")
    for (const drawing of container.querySelectorAll("svg")) expect(drawing).not.toHaveClass("max-w-full")
  })
})

describe("note display", () => {
  it("lights the letter of every note the detector can name", () => {
    for (const note of [...NOTES_SHARP, ...NOTES_FLAT]) {
      const { container } = render(
        <NoteDisplay note={note} frequency={440} cents={0} tuningStatus="in-tune" />,
      )
      const lit = [...container.querySelectorAll(".segments-lit:not(.segments-small) polygon")].map((p) => p.getAttribute("points"))
      expect(lit.join("|"), note).toBe(litShape(note[0]))
      expect(container.querySelectorAll(".stroke-led"), note).toHaveLength(note.length > 1 ? 1 : 0)
      cleanup()
    }
  })

  it("says the note in words, with its octave", () => {
    render(<NoteDisplay note="Eb4" frequency={308} cents={-19} tuningStatus="flat" />)

    expect(screen.getByText("E flat 4")).toBeInTheDocument()
    expect(screen.getByText("308.0 Hz")).toBeInTheDocument()
    expect(screen.getByText("-19 cents")).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("Tune up")
  })

  it("lights the same reading as it says, once for each", () => {
    const { container } = render(<NoteDisplay note="E2" frequency={82.6} cents={4} tuningStatus="sharp" />)
    const [frequency, cents] = [...container.querySelectorAll(".segments-small.segments-lit")].map((drawing) => readSegments(drawing.parentElement as Element).text)
    expect([frequency, cents]).toEqual(["82.6", "+04"])
    expect(screen.getByText("82.6 Hz")).toBeInTheDocument()
    expect(screen.getByText("+4 cents")).toBeInTheDocument()
    // The words lie over the digits, not under them, where a screen reader that is
    // led by a finger would find only a drawing.
    for (const text of ["82.6 Hz", "+4 cents"]) expect(screen.getByText(text)).toHaveClass("relative", "z-1")
    // The units beside the digits are not read out a second time.
    for (const unit of ["Hz", "cents"]) expect(screen.getByText(unit)).toHaveAttribute("aria-hidden", "true")
  })

  it("keeps the sharp or flat lit when the octave is shown", () => {
    // The octave digit once took the flat's place, so E flat 4 read "E 4".
    for (const note of [...NOTES_SHARP, ...NOTES_FLAT].filter((name) => name.length > 1)) {
      const { container } = render(
        <NoteDisplay note={`${note}4`} frequency={311.1} cents={0} tuningStatus="in-tune" />,
      )
      expect(container.querySelectorAll(".stroke-led"), note).toHaveLength(1)
      const drawn = container.querySelector(".stroke-led path")?.getAttribute("d")
      cleanup()

      const { container: plain } = render(
        <NoteDisplay note={note} frequency={311.1} cents={0} tuningStatus="in-tune" />,
      )
      expect(plain.querySelector(".stroke-led path")?.getAttribute("d"), note).toBe(drawn)
      cleanup()
    }
  })

  it("does not ask for a note while the app cannot hear one", () => {
    render(<NoteDisplay note={null} frequency={null} cents={0} tuningStatus={null} idleText="Standby" />)

    expect(screen.getByRole("status")).toHaveTextContent("Standby")
  })

  it("asks for a note when nothing is heard", () => {
    render(<NoteDisplay note={null} frequency={null} cents={0} tuningStatus={null} />)

    expect(screen.getByRole("status")).toHaveTextContent("Play a note")
    expect(screen.queryByText(/Hz/)).toBeNull()
  })
})

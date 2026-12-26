import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { NoteDisplay } from "@/components/tuner/note-display"
import { SegmentDisplay } from "@/components/ui/segment-display"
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

describe("note display", () => {
  it("lights the letter of every note the detector can name", () => {
    for (const note of [...NOTES_SHARP, ...NOTES_FLAT]) {
      const { container } = render(
        <NoteDisplay note={note} frequency={440} cents={0} tuningStatus="in-tune" />,
      )
      const lit = [...container.querySelectorAll(".segments-lit polygon")].map((p) => p.getAttribute("points"))
      expect(lit.join("|"), note).toBe(litShape(note[0]))
      expect(container.querySelectorAll(".stroke-led"), note).toHaveLength(note.length > 1 ? 1 : 0)
      cleanup()
    }
  })

  it("says the note in words, with its octave", () => {
    render(<NoteDisplay note="Eb4" frequency={308} cents={-19} tuningStatus="flat" />)

    expect(screen.getByText("E flat 4")).toBeInTheDocument()
    expect(screen.getByText("308.0 Hz")).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("Tune up")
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

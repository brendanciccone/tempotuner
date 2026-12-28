import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Knob } from "@/components/ui/knob"

// jsdom has no pointer capture.
beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = vi.fn()
})

afterEach(() => {
  cleanup()
  delete (HTMLElement.prototype as Partial<HTMLElement>).setPointerCapture
})

const renderKnob = (value: number) => {
  const onValueChange = vi.fn()
  render(
    <Knob
      value={value}
      min={40}
      max={240}
      onValueChange={onValueChange}
      marks={[40, 240]}
      tickStep={20}
      aria-label="Tempo"
    />,
  )
  return { knob: screen.getByRole("slider", { name: "Tempo" }), onValueChange }
}

const pointer = (clientX: number, clientY: number, pointerId = 1) => ({ clientX, clientY, pointerId, button: 0 })

describe("knob picture", () => {
  it("turns its flutes with the painted line, to within half a step", () => {
    // 40 flutes, so the knob looks the same every 9 degrees, in 6 pictures.
    const [flute, step] = [360 / 40, 360 / 40 / 6]
    for (let value = 40; value <= 240; value++) {
      const { knob } = renderKnob(value)
      const angle = Number(/rotate\((-?[\d.]+)deg\)/.exec(screen.getByTestId("knob-cap").style.transform)?.[1])
      const frame = Number(knob.style.getPropertyValue("--frame"))
      expect([0, 1, 2, 3, 4, 5]).toContain(frame)
      const apart = (((angle - frame * step) % flute) + flute * 1.5) % flute - flute / 2
      expect(Math.abs(apart), `${value}`).toBeLessThanOrEqual(step / 2 + 1e-9)
      cleanup()
    }
  })
})

describe("knob keyboard", () => {
  it.each([
    ["ArrowUp", 121],
    ["ArrowRight", 121],
    ["ArrowDown", 119],
    ["ArrowLeft", 119],
    ["PageUp", 130],
    ["PageDown", 110],
    ["Home", 40],
    ["End", 240],
  ])("%s moves 120 to %i", (key, expected) => {
    const { knob, onValueChange } = renderKnob(120)
    fireEvent.keyDown(knob, { key })
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(expected)
  })

  it("stays inside its range", () => {
    const { knob, onValueChange } = renderKnob(235)
    fireEvent.keyDown(knob, { key: "PageUp" })
    expect(onValueChange).toHaveBeenLastCalledWith(240)
  })

  it("leaves browser shortcuts alone", () => {
    const { knob, onValueChange } = renderKnob(120)
    fireEvent.keyDown(knob, { key: "ArrowLeft", altKey: true })
    expect(onValueChange).not.toHaveBeenCalled()
  })
})

describe("knob dragging", () => {
  it("does not move on a press alone", () => {
    const { knob, onValueChange } = renderKnob(120)
    fireEvent.pointerDown(knob, pointer(10, 90))
    fireEvent.pointerMove(knob, pointer(10, 90))
    expect(onValueChange).not.toHaveBeenCalled()
  })

  it("turns up for a drag up or right, and stops at the end", () => {
    const { knob, onValueChange } = renderKnob(120)
    fireEvent.pointerDown(knob, pointer(100, 100))
    fireEvent.pointerMove(knob, pointer(100, 60))
    expect(onValueChange).toHaveBeenLastCalledWith(140)
    fireEvent.pointerMove(knob, pointer(110, 60))
    expect(onValueChange).toHaveBeenLastCalledWith(145)
    fireEvent.pointerMove(knob, pointer(100, -900))
    expect(onValueChange).toHaveBeenLastCalledWith(240)
  })

  it("answers at once when a drag past the end turns back", () => {
    const { knob, onValueChange } = renderKnob(230)
    fireEvent.pointerDown(knob, pointer(100, 100))
    fireEvent.pointerMove(knob, pointer(100, 0))
    expect(onValueChange).toHaveBeenLastCalledWith(240)
    fireEvent.pointerMove(knob, pointer(100, 4))
    expect(onValueChange).toHaveBeenLastCalledWith(238)
  })

  it("ignores a second finger and any movement after release", () => {
    const { knob, onValueChange } = renderKnob(120)
    fireEvent.pointerDown(knob, pointer(100, 100, 1))
    fireEvent.pointerDown(knob, pointer(200, 200, 2))
    fireEvent.pointerMove(knob, pointer(200, 100, 2))
    fireEvent.pointerUp(knob, pointer(100, 100, 1))
    fireEvent.pointerMove(knob, pointer(100, 20, 1))
    expect(onValueChange).not.toHaveBeenCalled()
  })
})

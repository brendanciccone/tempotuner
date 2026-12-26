import { describe, expect, it } from "vitest"
import { findTarget, INSTRUMENTS, stringFrequency } from "@/utils/instruments"
import { findClosestNote } from "@/utils/note-utils"

const shift = (frequency: number, cents: number) => frequency * 2 ** (cents / 1200)

describe("instrument strings", () => {
  it.each(Object.values(INSTRUMENTS).flatMap(({ strings }) => strings.map((string) => [string.note, string] as const)))(
    "%s is named after the note it sounds",
    (note, string) => {
      expect(findClosestNote(stringFrequency(string, 440), 440, false)).toMatchObject({ note, cents: 0 })
    },
  )

  it("sounds the standard pitches, and follows the A4 reference", () => {
    const [lowE] = INSTRUMENTS.guitar.strings
    expect(stringFrequency(lowE, 440)).toBeCloseTo(82.407, 2)
    expect(stringFrequency(lowE, 432)).toBeCloseTo(80.909, 2)
    expect(stringFrequency(INSTRUMENTS.bass.strings[0], 440)).toBeCloseTo(41.203, 2)
  })
})

describe("findTarget", () => {
  it("reads a slack string as that string, not as the note it has sunk to", () => {
    const sunk = shift(82.407, -200)
    expect(findTarget(sunk, 440, false, "any")).toMatchObject({ note: "D2", tuningStatus: "in-tune" })
    expect(findTarget(sunk, 440, false, "guitar")).toMatchObject({ note: "E2", cents: -200, tuningStatus: "flat" })
  })

  it("picks the nearer of two strings", () => {
    expect(findTarget(shift(110, -240), 440, false, "guitar").note).toBe("A2")
    expect(findTarget(shift(110, -260), 440, false, "guitar").note).toBe("E2")
  })

  it("goes back to the nearest note far from every string", () => {
    expect(findTarget(659.26, 440, false, "guitar")).toMatchObject({ note: "E5", tuningStatus: "in-tune" })
  })
})

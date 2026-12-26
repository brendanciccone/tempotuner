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

  it("stays with the string on the readout until another is clearly nearer", () => {
    // A3, halfway between the G and B strings.
    for (const cents of [-10, 0, 10]) {
      expect(findTarget(shift(220, cents), 440, false, "guitar", "G3").note).toBe("G3")
      expect(findTarget(shift(220, cents), 440, false, "guitar", "B3").note).toBe("B3")
    }
    expect(findTarget(shift(220, 20), 440, false, "guitar", "G3").note).toBe("B3")
    expect(findTarget(shift(220, -20), 440, false, "guitar", "B3").note).toBe("G3")
  })

  it.each([
    ["guitar", "G4", 391.995],
    ["guitar", "C#2", 69.296],
    ["bass", "A#2", 116.541],
    ["bass", "C#1", 34.648],
  ] as const)("on %s, reads %s the same a few cents either way", (instrument, _, frequency) => {
    const notes = [-3, 0, 3].map((cents) => findTarget(shift(frequency, cents), 440, false, instrument).note)
    expect(new Set(notes).size).toBe(1)
  })

  it("goes back to the nearest note far from every string", () => {
    expect(findTarget(659.26, 440, false, "guitar")).toMatchObject({ note: "E5", tuningStatus: "in-tune" })
  })
})

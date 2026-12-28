import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TuningIndicator } from "@/components/tuner/tuning-indicator"
import {
  DEFAULT_A4_FREQ,
  findClosestNote,
  IN_TUNE_CENTS,
  METER_RANGE_CENTS,
  STAYS_IN_TUNE_CENTS,
  tuningStatusOf,
} from "@/utils/note-utils"

afterEach(cleanup)

/** The needle's angle from upright, in degrees. */
const needleAngle = (container: HTMLElement): number => {
  const needle = container.querySelector<SVGElement>("[data-testid='needle']")
  const match = /rotate\((-?[\d.]+)deg\)/.exec(needle?.style.transform ?? "")
  if (!match) throw new Error("needle angle not found")
  return Number(match[1])
}

/**
 * The angles the drawn zone really spans, worked out from its path and the
 * point the needle turns on, so the two are compared as they appear.
 */
const zoneBounds = (container: HTMLElement): { from: number; to: number } => {
  const d = container.querySelector("[data-testid='in-tune-zone']")?.getAttribute("d")
  const needle = container.querySelector<SVGElement>("[data-testid='needle']")
  const ends = /^M ([\d.]+) ([\d.]+) A .* ([\d.]+) ([\d.]+)$/.exec(d ?? "")
  const pivot = /^([\d.]+)px ([\d.]+)px$/.exec(needle?.style.transformOrigin ?? "")
  if (!ends || !pivot) throw new Error("zone or pivot not found")

  const [pivotX, pivotY] = [Number(pivot[1]), Number(pivot[2])]
  const angleTo = (x: string, y: string) => (Math.atan2(Number(x) - pivotX, pivotY - Number(y)) * 180) / Math.PI
  return { from: angleTo(ends[1], ends[2]), to: angleTo(ends[3], ends[4]) }
}

const renderAt = (cents: number, status: "flat" | "sharp" | "in-tune") =>
  render(<TuningIndicator cents={cents} tuningStatus={status} />)

const litLamps = (container: HTMLElement): (string | null | undefined)[] =>
  [...container.querySelectorAll(".lamp[data-lit='true']")].map((lamp) => lamp.parentElement?.textContent)

// ----------------------------------------------------------------
// Boundaries and disagreements first
// ----------------------------------------------------------------

describe("tuning meter geometry", () => {
  it("puts the needle exactly on the zone edges at the in-tune boundary", () => {
    // Regression: the needle and the zone once used different scales, so the
    // needle could sit inside the zone while the panel read "sharp".
    const { container: sharpEdge } = renderAt(STAYS_IN_TUNE_CENTS, "in-tune")
    expect(needleAngle(sharpEdge)).toBeCloseTo(zoneBounds(sharpEdge).to, 2)

    const { container: flatEdge } = renderAt(-STAYS_IN_TUNE_CENTS, "in-tune")
    expect(needleAngle(flatEdge)).toBeCloseTo(zoneBounds(flatEdge).from, 2)
  })

  it("clamps the needle to full scale, and reaches it at the range the labels claim", () => {
    const { container: atRange } = renderAt(METER_RANGE_CENTS, "sharp")
    const { container: beyond } = renderAt(METER_RANGE_CENTS * 4, "sharp")
    const { container: below } = renderAt(-METER_RANGE_CENTS * 4, "flat")

    expect(needleAngle(atRange)).toBe(45)
    expect(needleAngle(beyond)).toBe(45)
    expect(needleAngle(below)).toBe(-45)
  })

  it("parks the needle at centre, with every lamp out, when nothing is heard", () => {
    const { container } = render(<TuningIndicator cents={40} tuningStatus={null} />)

    expect(needleAngle(container)).toBe(0)
    expect(litLamps(container)).toEqual([])
  })

  it("lights one lamp, the one that names the status", () => {
    expect(litLamps(renderAt(-20, "flat").container)).toEqual(["Flat"])
    expect(litLamps(renderAt(0, "in-tune").container)).toEqual(["In tune"])
    expect(litLamps(renderAt(20, "sharp").container)).toEqual(["Sharp"])
  })
})

// ----------------------------------------------------------------
// The meter and the classifier must agree across the whole range
// ----------------------------------------------------------------

describe("meter agrees with the classifier", () => {
  it("puts the needle in the zone exactly when the detected pitch is in tune", () => {
    // Sweep real frequencies rather than asserting on the constant, so the two
    // halves of the system are compared through their actual behaviour.
    for (let cents = -20; cents <= 20; cents++) {
      const frequency = DEFAULT_A4_FREQ * Math.pow(2, cents / 1200)
      const { tuningStatus, cents: reported } = findClosestNote(frequency, DEFAULT_A4_FREQ, false)

      const { container } = renderAt(reported, tuningStatus)
      const { from, to } = zoneBounds(container)
      const angle = needleAngle(container)
      const insideZone = angle >= from - 1e-2 && angle <= to + 1e-2

      expect(insideZone, `${reported} cents: status ${tuningStatus}, needle at ${angle} degrees`).toBe(
        tuningStatus === "in-tune",
      )
      cleanup()
    }
  })

  it("draws the zone a note still has to reach until it is in tune", () => {
    const { container } = renderAt(IN_TUNE_CENTS + 1, "sharp")
    expect(zoneBounds(container).to).toBeCloseTo((IN_TUNE_CENTS / METER_RANGE_CENTS) * 45, 2)
    expect(needleAngle(container)).toBeGreaterThan(zoneBounds(container).to)
  })

  it("keeps the needle in the zone for as long as the note stays in tune", () => {
    for (let cents = -8; cents <= 8; cents++) {
      const status = tuningStatusOf(cents, "in-tune")
      const { container } = renderAt(cents, status)
      const { from, to } = zoneBounds(container)
      const angle = needleAngle(container)
      expect(angle >= from - 1e-2 && angle <= to + 1e-2, `${cents} cents`).toBe(status === "in-tune")
      cleanup()
    }
  })

  // Regression: at 300% zoom the screen counts as shorter than what sits around
  // the meter, and a limit of only the space left shrank the meter to nothing.
  it("keeps a floor under the meter's height on a very short screen", () => {
    const { container } = render(<TuningIndicator cents={0} tuningStatus={null} />)
    expect(container.querySelector("svg")?.getAttribute("class")).toMatch(/short:max-h-\[max\(\d+rem,/)
  })
})

describe("meter scale", () => {
  it("joins the arc to the tick at each end in one line", () => {
    // They were separate strokes, which left a notch in both corners.
    const { container } = render(<TuningIndicator cents={0} tuningStatus="in-tune" />)
    const scale = container.querySelector("[data-testid='scale']")
    expect(scale?.getAttribute("d")).toMatch(/^M [\d. ]+L [\d.]+ [\d.]+ A [\d. ]+L [\d. ]+$/)
    expect(scale?.getAttribute("stroke-linejoin")).toBe("miter")
    // Of 21 places, the two ends are in that line, and the two five cents out
    // are the edges of the green zone.
    const turns = [...container.querySelectorAll("line")].map((line) => Number(/rotate\((-?[\d.]+)/.exec(line.getAttribute("transform") ?? "")?.[1]))
    expect(turns).toHaveLength(17)
    expect(Math.max(...turns.map(Math.abs))).toBeLessThan(45)
  })

  it("keeps the needle in front of the print", () => {
    // The print is masked, which lifts it over a drawing that has no position:
    // the needle ran behind the scale and the green zone.
    const { container } = render(<TuningIndicator cents={0} tuningStatus="in-tune" />)
    const print = container.querySelector("[data-testid='scale']")?.closest("svg")
    const needle = container.querySelector("[data-testid='needle']")?.closest("svg")
    expect(print).toHaveClass("ink")
    expect(needle).toHaveClass("relative")
    expect(print?.nextElementSibling).toBe(needle)
  })
})

import { cleanup, render } from "@testing-library/react"
import type { ComponentProps } from "react"
import { afterEach, describe, expect, expectTypeOf, it } from "vitest"
import { ScaleFigure, figureReach } from "@/components/tuner/scale-figure"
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
  const turnOf = (line: Element) => Number(/rotate\((-?[\d.]+)/.exec(line.getAttribute("transform") ?? "")?.[1])

  it("lines the scale with stripes on both sides, never under the green zone", () => {
    // They once ran the whole way, with red under the green zone.
    for (const status of ["in-tune", "sharp", null] as const) {
      const { container, unmount } = render(<TuningIndicator cents={0} tuningStatus={status} />)
      const centsAt = (x: number, y: number) => (Math.atan2(x - 170, 232 - y) * 180) / Math.PI / 0.9
      const endsOf = (selector: string) =>
        [...container.querySelectorAll(selector)].map((path) =>
          [...(path.getAttribute("d") ?? "").matchAll(/M ([\d.]+) ([\d.]+) A [\d.]+ [\d.]+ 0 0 1 ([\d.]+) ([\d.]+)/g)].flatMap(([, ...at]) => {
            const [x1, y1, x2, y2] = at.map(Number)
            return [Math.round(centsAt(x1, y1)), Math.round(centsAt(x2, y2))]
          }),
        )
      expect(endsOf("[data-testid='stripes'] path")).toEqual(Array(3).fill([-50, -5, 5, 50]))
      const [[from, to]] = endsOf("[data-testid='in-tune-zone']")
      expect(from).toBeGreaterThanOrEqual(-5)
      expect(to).toBeLessThanOrEqual(5)
      unmount()
    }
  })

  it("runs the tick at each end through the arc and the stripes", () => {
    // The arc and the end ticks once met corner to corner, which left a notch
    // in both. A tick that crosses the arc has no corner to leave one in.
    const { container } = render(<TuningIndicator cents={0} tuningStatus="in-tune" />)
    const radius = Number(/A ([\d.]+)/.exec(container.querySelector("[data-testid='scale']")?.getAttribute("d") ?? "")?.[1])
    const pivotY = Number(/ ([\d.]+)px$/.exec(container.querySelector<SVGElement>("[data-testid='needle']")?.style.transformOrigin ?? "")?.[1])
    const stripes = container.querySelector("[data-testid='stripes']")
    const innermost = Math.min(...[...(stripes?.querySelectorAll("path") ?? [])].map((path) => Number(/A ([\d.]+)/.exec(path.getAttribute("d") ?? "")?.[1])))
    const halfStripe = Number(stripes?.getAttribute("stroke-width")) / 2

    const ticks = [...container.querySelectorAll("line")]
    // Of 21 places, the two five cents out are the edges of the green zone.
    expect(ticks).toHaveLength(19)
    const ends = ticks.filter((tick) => Math.abs(turnOf(tick)) === 45)
    expect(ends).toHaveLength(2)
    for (const tick of ends) {
      const [inner, outer] = ["y1", "y2"].map((y) => pivotY - Number(tick.getAttribute(y)))
      expect(inner).toBeCloseTo(innermost - halfStripe, 5)
      expect(outer).toBeGreaterThan(radius)
    }
  })

  it("numbers the scale the same both ways, with nothing at the middle but 0", () => {
    const { container } = render(<TuningIndicator cents={0} tuningStatus="in-tune" />)
    const figures = [...container.querySelectorAll("[data-testid='scale-figure']")]
    expect(figures.map((figure) => figure.getAttribute("data-value"))).toEqual(["50", "30", "10", "0", "10", "30", "50"])
  })

  it("takes only the numbers that there are figures for", () => {
    // A 2 or a 7 would crash the page. Checked by "astro check", not when the tests run.
    expectTypeOf<ComponentProps<typeof ScaleFigure>["value"]>().toEqualTypeOf<0 | 10 | 30 | 50>()
    expectTypeOf(figureReach).parameter(0).toEqualTypeOf<0 | 10 | 30 | 50>()
  })

  it("throws one soft shadow from the needle, straight down", () => {
    // Two strokes, one over the other, read as a grey stripe down each side.
    const { container } = render(<TuningIndicator cents={-34} tuningStatus="flat" />)
    const shadow = container.querySelector("[data-testid='needle-shadow']")
    const needle = container.querySelector<SVGElement>("[data-testid='needle']")
    // Shifted outside the rotation, or it would fall sideways as the needle leans.
    expect(shadow?.getAttribute("transform")).toMatch(/^translate\(0 [\d.]+\)$/)
    expect(shadow?.querySelector("g")?.style.transform).toBe(needle?.style.transform)
    // Everything drawn in it fades out, along its sides and beyond the tip.
    const fills = [...(shadow?.querySelectorAll("path") ?? [])].map((path) => path.getAttribute("fill"))
    expect(fills).toEqual(["url(#needle-shadow)", "url(#needle-shadow-end)"])
    for (const id of ["needle-shadow", "needle-shadow-end"]) {
      const stops = [...container.querySelectorAll(`#${id} stop`)].map((stop) => Number(stop.getAttribute("stop-opacity")))
      expect(stops[stops.length - 1], id).toBe(0)
      expect(Math.max(...stops), id).toBe(stops[0])
    }
    // And the needle and the shadow are all that turns behind it.
    const turning = [...container.querySelectorAll<SVGElement>("svg [style*='rotate']")]
    expect(turning.indexOf(needle as SVGElement)).toBe(1)
  })

  it("runs the needle on below its pivot to the foot of the tallest window", () => {
    // In High Contrast there is no cover, and in a tall window it ended in mid-air.
    const { container } = render(<TuningIndicator cents={0} tuningStatus="in-tune" />)
    const needle = container.querySelector<SVGElement>("[data-testid='needle']")
    const foot = Number(/^M [\d.]+ ([\d.]+)/.exec(needle?.getAttribute("d") ?? "")?.[1])
    const height = Number(needle?.closest("svg")?.getAttribute("viewBox")?.split(" ")[3])
    expect(foot).toBeGreaterThan(height + 52)
  })

  it("prints nothing that the needle covers when a note is in tune", () => {
    // The name and "Cents" were on the centre line, cut through by the needle.
    const { container } = render(<TuningIndicator cents={0} tuningStatus="in-tune" />)
    expect(container.querySelector(".ink text[text-anchor='middle']")).toBeNull()
    expect(container.querySelector(".ink text")).toHaveAttribute("text-anchor", "end")
  })

  it("keeps the needle in front of the print", () => {
    // The print is masked, which lifts it over a drawing that has no position:
    // the needle ran behind the scale and the green zone.
    const { container } = render(<TuningIndicator cents={0} tuningStatus="in-tune" />)
    const print = container.querySelector("[data-testid='scale']")?.closest("svg")
    const window = container.querySelector("[data-testid='needle']")?.closest("svg")?.parentElement
    expect(print).toHaveClass("ink")
    expect(window).toHaveClass("absolute")
    expect(print?.nextElementSibling).toBe(window)
  })
})

/** The segments of a small LED digit, by where the middle of each one lies in the
    digit's own 60 by 100 box. */
const PLACES: Record<string, [number, number]> = {
  a: [30, 7],
  b: [53, 28.5],
  c: [53, 71.5],
  d: [30, 93],
  e: [7, 71.5],
  f: [7, 28.5],
  g: [30, 50],
}
const DIGITS: Record<string, string> = {
  abcdef: "0",
  bc: "1",
  abdeg: "2",
  abcdg: "3",
  bcfg: "4",
  acdfg: "5",
  acdefg: "6",
  abc: "7",
  abcdefg: "8",
  abcdfg: "9",
}

export interface SegmentReading {
  /** What someone looking at the display reads, without the places left dark. */
  text: string
  /** Where each character stands, from the left of the display. */
  at: number[]
}

/** Reads a small LED display from the segments that are lit, as an eye does: the
    text beside it, for screen readers, says nothing about what is drawn. */
export const readSegments = (readout: Element): SegmentReading => {
  const middles = [...readout.querySelectorAll(".segments-lit polygon")].map((segment) => {
    const points = (segment.getAttribute("points") ?? "").split(" ").map((point) => point.split(",").map(Number))
    const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)]
    const shift = Number(/translate\(([\d.]+)/.exec(segment.getAttribute("transform") ?? "")?.[1])
    const width = Math.max(...xs) - Math.min(...xs)
    return { shift, x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2, isShort: width < 20 && Math.max(...ys) - Math.min(...ys) < 24 }
  })

  const found: { at: number; character: string }[] = []
  for (const shift of new Set(middles.map((middle) => middle.shift))) {
    const here = middles.filter((middle) => middle.shift === shift)
    // The point is the one short segment on the baseline.
    for (const point of here.filter(({ y, isShort }) => isShort && y > 85)) found.push({ at: point.shift + point.x, character: "." })
    const strokes = here.filter(({ y, isShort }) => !(isShort && y > 85))
    if (strokes.length === 0) continue
    if (strokes.every(({ x, y }) => x === 30 && Math.abs(y - 50) < 25)) {
      found.push({ at: shift, character: strokes.length === 1 ? "-" : strokes.length === 3 ? "+" : "?" })
      continue
    }
    const lit = strokes.map(({ x, y }) => Object.entries(PLACES).find(([, [px, py]]) => Math.abs(px - x) < 1 && Math.abs(py - y) < 1)?.[0] ?? "?")
    found.push({ at: shift, character: DIGITS[lit.sort().join("")] ?? "?" })
  }
  found.sort((a, b) => a.at - b.at)
  return { text: found.map(({ character }) => character).join(""), at: found.map(({ at }) => at) }
}

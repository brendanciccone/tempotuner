// @vitest-environment node
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { describe, expect, it } from "vitest"

// ----------------------------------------------------------------
// The theme tests compare colour tokens, but lettering on a part sits on its
// rendered picture, where light and sheen move the colour away from the token.
// ----------------------------------------------------------------

const repoRoot = path.resolve(import.meta.dirname, "../..")

interface Sharp {
  (file: string): { ensureAlpha: () => { raw: () => { toBuffer: (o: { resolveWithObject: true }) => Promise<Raw> } } }
}
interface Raw {
  data: Uint8Array
  info: { width: number; height: number; channels: number }
}

/** The image library Astro itself brings, so the app needs no other. */
const astroRequire = createRequire(createRequire(import.meta.url).resolve("astro"))
const sharp = astroRequire("sharp") as Sharp

const readToken = (token: string): number[] => {
  const hex = css.match(new RegExp(`${token}:\\s*#([0-9a-f]{6});`))?.[1]
  if (!hex) throw new Error(`${token} is not defined in src/styles/globals.css`)
  return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16))
}

const luminance = (rgb: ArrayLike<number>): number => {
  const [r, g, b] = [rgb[0], rgb[1], rgb[2]].map((channel) => {
    const scaled = channel / 255
    return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const readPicture = (picture: string, type = "webp"): Promise<Raw> =>
  sharp(path.join(repoRoot, `src/assets/panel/${picture}.${type}`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

const css = readFileSync(path.join(repoRoot, "src/styles/globals.css"), "utf8")

/** How much of the ink's colour is left where its sheen is thinnest, first for
    dark print and then for light. The surface makes up the rest. */
const inkCover = async (): Promise<number[]> => {
  const { data, info } = await readPicture("ink", "png")
  let cover = 0
  for (let at = 3; at < data.length; at += info.channels) cover += data[at] / 255 / (info.width * info.height)
  return [...css.matchAll(/--ink-sheen: linear-gradient\((.*)\);/g)].map(
    ([, stops]) => cover * Math.min(...[...stops.matchAll(/rgba\(0, 0, 0, ([\d.]+)\)/g)].map(([, alpha]) => Number(alpha))),
  )
}

const contrast = (print: number[], surface: ArrayLike<number>, cover: number): number => {
  const [a, b] = [luminance(print.map((channel, i) => channel * cover + surface[i] * (1 - cover))), luminance(surface)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** The lowest contrast between a colour and the middle of a picture, where the lettering goes. */
const worstContrast = async (picture: string, token: string, cover: number): Promise<number> => {
  const { data, info } = await readPicture(picture)
  const print = readToken(token)
  let worst = Infinity
  for (let y = Math.ceil(info.height * 0.36); y < info.height * 0.64; y++) {
    for (let x = Math.ceil(info.width * 0.35); x < info.width * 0.65; x++) {
      const at = (y * info.width + x) * info.channels
      worst = Math.min(worst, contrast(print, data.subarray(at, at + 3), cover))
    }
  }
  return worst
}

// WCAG AA for normal text, as the letters come out through their ink.
describe("lettering on the rendered parts", () => {
  it.each([
    ["key-cream", "--print"],
    ["key-cream-down", "--print"],
    ["key-dark", "--band-print"],
    ["key-dark-down", "--band-print"],
    ["bezel", "--band-print"],
    ["pad", "--band-print"],
    ["pad-lit", "--print"],
    ["plaque-red", "--band-print"],
    ["plaque-blue", "--band-print"],
    ["plaque-green", "--band-print"],
  ])("is readable on %s in %s", async (picture, token) => {
    const [dark, light] = await inkCover()
    // The pad's print turns dark when it lights, under the sheen of light print.
    const cover = token === "--print" && picture !== "pad-lit" ? dark : light
    expect(await worstContrast(picture, token, cover)).toBeGreaterThanOrEqual(4.5)
  })

  it.each([
    ["key-red", "--band-print", "primary"],
    ["key-orange", "--print", "secondary"],
  ])("is solid on %s, which leaves no contrast to spare", async (picture, token, accent) => {
    expect(await worstContrast(picture, token, 1)).toBeGreaterThanOrEqual(4.5)
    expect(await worstContrast(`${picture}-down`, token, 1)).toBeGreaterThanOrEqual(4.5)
    expect(css).toMatch(new RegExp(`\\.step\\[data-accent="${accent}"\\] \\.ink[^{}]*\\{[^}]*\\smask-image: none;`))
  })

  it.each([
    ["--print", "--plate"],
    ["--print-soft", "--plate"],
    ["--dial-print", "--dial"],
  ])("is readable in %s straight on %s", async (token, surface) => {
    const [dark] = await inkCover()
    expect(contrast(readToken(token), readToken(surface), dark)).toBeGreaterThanOrEqual(4.5)
  })

  it("is readable on bezel in --mustard, which has no ink", async () => {
    expect(await worstContrast("bezel", "--mustard", 1)).toBeGreaterThanOrEqual(4.5)
  })

  it("has its ink in the stylesheet, not in a file to wait for", () => {
    // The build puts pictures under 4 KB there. Until a mask loads, what it is
    // on does not show at all.
    expect(readFileSync(path.join(repoRoot, "src/assets/panel/ink.png")).length).toBeLessThan(4096)
  })
})

// The keys once went from dark at the top to light at the bottom, and threw
// their shadows to the right: lit from below and from the side at once.
describe("light on the rendered parts", () => {
  const raised = ["key-cream", "key-dark", "key-red", "key-orange", "bezel", "pad"]

  it.each([...raised, "key-cream-down", "key-dark-down"])("falls on %s from above", async (picture) => {
    const { data, info } = await readPicture(picture)
    const rowAt = (part: number) => {
      const at = (Math.round(info.height * part) * info.width + Math.round(info.width / 2)) * info.channels
      return luminance(data.subarray(at, at + 3))
    }
    expect(rowAt(0.36)).toBeGreaterThan(rowAt(0.64))
  })

  it.each(raised)("throws the shadow of %s straight down", async (picture) => {
    const { data, info } = await readPicture(picture)
    // How much shadow lies on the panel: to the left, to the right and below.
    const reach = Math.floor(info.width * 0.16)
    const [from, to] = [Math.round(info.height * 0.3), Math.round(info.height * 0.8)]
    const shade = (x0: number, y0: number, width: number, height: number) => {
      let sum = 0
      for (let y = y0; y < y0 + height; y++) {
        for (let x = x0; x < x0 + width; x++) sum += data[(y * info.width + x) * info.channels + 3]
      }
      return sum / (width * height)
    }
    const left = shade(0, from, reach, to - from)
    const right = shade(info.width - reach, from, reach, to - from)
    const below = shade(from, info.height - reach, to - from, reach)
    const above = shade(from, 0, to - from, reach)
    expect(Math.abs(left - right)).toBeLessThan(below * 0.05)
    expect(below).toBeGreaterThan(above * 2)
  })
})

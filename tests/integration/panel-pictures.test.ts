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
  (file: string): { removeAlpha: () => { raw: () => { toBuffer: (o: { resolveWithObject: true }) => Promise<Raw> } } }
}
interface Raw {
  data: Uint8Array
  info: { width: number; height: number; channels: number }
}

/** The image library Astro itself brings, so the app needs no other. */
const astroRequire = createRequire(createRequire(import.meta.url).resolve("astro"))
const sharp = astroRequire("sharp") as Sharp

const readToken = (token: string): number[] => {
  const css = readFileSync(path.join(repoRoot, "src/styles/globals.css"), "utf8")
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

/** The lowest contrast between a colour and the middle of a picture, where the lettering goes. */
const worstContrast = async (picture: string, token: string): Promise<number> => {
  const { data, info } = await sharp(path.join(repoRoot, `src/assets/panel/${picture}.webp`))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const text = luminance(readToken(token))
  let worst = Infinity
  for (let y = Math.ceil(info.height * 0.36); y < info.height * 0.64; y++) {
    for (let x = Math.ceil(info.width * 0.35); x < info.width * 0.65; x++) {
      const at = (y * info.width + x) * info.channels
      const surface = luminance(data.subarray(at, at + 3))
      worst = Math.min(worst, (Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05))
    }
  }
  return worst
}

describe("lettering on the rendered parts", () => {
  // WCAG AA for normal text.
  it.each([
    ["key-cream", "--print"],
    ["key-cream-down", "--print"],
    ["key-dark", "--band-print"],
    ["key-dark-down", "--band-print"],
    ["key-red", "--band-print"],
    ["key-red-down", "--band-print"],
    ["key-orange", "--print"],
    ["key-orange-down", "--print"],
    ["bezel", "--band-print"],
    ["pad", "--band-print"],
    ["pad-lit", "--print"],
    ["plaque-red", "--band-print"],
    ["plaque-blue", "--band-print"],
    ["plaque-green", "--band-print"],
  ])("is readable on %s in %s", async (picture, token) => {
    expect(await worstContrast(picture, token)).toBeGreaterThanOrEqual(4.5)
  })
})

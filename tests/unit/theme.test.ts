import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const repoRoot = path.resolve(__dirname, "../..")
const globalsCss = readFileSync(path.join(repoRoot, "src/styles/globals.css"), "utf8")

const markupFiles = ["src", "components"].flatMap((dir) =>
  readdirSync(path.join(repoRoot, dir), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(tsx|astro)$/.test(file))
    .map((file) => path.join(dir, file)),
)

/** Read a `--token: #rrggbb;` declaration, the first being the normal theme. */
const readToken = (token: string): string => {
  const match = globalsCss.match(new RegExp(`${token}:\\s*(#[0-9a-f]{6});`))
  if (!match) throw new Error(`${token} is not defined in src/styles/globals.css`)
  return match[1]
}

const channelLuminance = (channel: number): number => {
  const scaled = channel / 255
  return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
}

/** WCAG relative luminance of a `#rrggbb` string. */
const relativeLuminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b)
}

const contrastRatio = (a: string, b: string): number => {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return (lighter + 0.05) / (darker + 0.05)
}

// Studio Rack is the only theme, by the owner's decision (CLAUDE.md).
describe("single theme", () => {
  it("has no light or dark pair, no theme variants and no theme switcher", () => {
    expect(globalsCss).not.toMatch(/\.dark\b|\.light\b|prefers-color-scheme|data-(?:style|theme)/)
    const switching = /next-themes|data-(?:style|theme)\b|(?<![\w-])dark:(?=[\w[-])/
    expect(markupFiles.filter((file) => switching.test(readFileSync(path.join(repoRoot, file), "utf8")))).toEqual([])
    expect(readFileSync(path.join(repoRoot, "package.json"), "utf8")).not.toContain("next-themes")
  })
})

describe("theme contrast", () => {
  // Every text colour on the surface it is used on, at WCAG AA for normal text.
  const textOnSurface = [
    ["--desk-print", "--desk"],
    ["--print", "--plate"],
    ["--print-soft", "--plate"],
    ["--print", "--plate-light"],
    ["--print", "--orange"],
    ["--print", "--mustard"],
    ["--band-print", "--band"],
    ["--band-print", "--band-light"],
    ["--band-print", "--red"],
    ["--band-print", "--blue"],
    ["--band-print", "--green"],
    ["--mustard", "--band"],
    ["--led", "--lens"],
    ["--lens-print", "--lens"],
    ["--dial-print", "--dial"],
  ] as const

  it.each(textOnSurface)("keeps %s readable on %s", (text, surface) => {
    expect(contrastRatio(readToken(text), readToken(surface))).toBeGreaterThanOrEqual(4.5)
  })

  it("keeps the needle, the in-tune zone and the focus rings at 3:1", () => {
    for (const [mark, surface] of [
      ["--red", "--dial"],
      ["--green", "--dial"],
      ["--blue", "--plate"],
      ["--mustard", "--band-light"],
    ]) {
      expect(contrastRatio(readToken(mark), readToken(surface)), `${mark} on ${surface}`).toBeGreaterThanOrEqual(3)
    }
  })
})

describe("theme colours", () => {
  it("come from the tokens, never from Tailwind's stock palette", () => {
    // Stock colours have no High Contrast mapping and drift off the theme.
    const stock =
      /\b(?:text|bg|border|ring|outline|stroke|fill|shadow|from|via|to)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/
    expect(markupFiles.filter((file) => stock.test(readFileSync(path.join(repoRoot, file), "utf8")))).toEqual([])
  })

  it("restates every colour token for Windows High Contrast", () => {
    const [normal, forced] = globalsCss.split("@media (forced-colors: active)")
    const colourTokens = [...normal.matchAll(/^ {2}(--[a-z-]+):\s*#[0-9a-f]{6};/gm)].map(([, token]) => token)

    expect(colourTokens.length).toBeGreaterThan(10)
    expect(colourTokens.filter((token) => !forced.includes(`${token}: `))).toEqual([])
  })

  // Regression: tokens that contrast in the theme can both become the text
  // colour there. Selected text and the no-JavaScript notice vanished that way.
  it("never puts text on its own colour in Windows High Contrast", () => {
    const [normal, forced] = globalsCss.split("@media (forced-colors: active)")
    const forcedValue = (token: string) => forced.match(new RegExp(`${token}: (\\w+);`))?.[1]

    const lostRules = [...normal.matchAll(/^ *(\S[^{};]*?) \{([^{}]*)\}/gm)].filter(([, selector, body]) => {
      const background = body.match(/background: var\((--[a-z-]+)\);/)?.[1]
      const text = body.match(/(?<![a-z-])color: var\((--[a-z-]+)\);/)?.[1]
      return background && text && forcedValue(background) === forcedValue(text) && !forced.includes(`${selector} {`)
    })
    expect(lostRules.map(([, selector]) => selector)).toEqual([])

    const classColour = (classes: string, prefix: string) => {
      const name = classes.match(new RegExp(`(?<![\\w:-])${prefix}-([a-z-]+)`))?.[1]
      const token = name && globalsCss.match(new RegExp(`--color-${name}: var\\((--[a-z-]+)\\);`))?.[1]
      return token && forcedValue(token)
    }
    const lostClasses = markupFiles.flatMap((file) =>
      [...readFileSync(path.join(repoRoot, file), "utf8").matchAll(/"([^"\n]*\bbg-[^"\n]*)"/g)]
        .map(([, classes]) => classes)
        .filter((classes) => {
          const surface = classColour(classes, "bg")
          const text = [...classes.matchAll(/(?<![\w:-])text-[a-z-]+/g)]
            .map(([name]) => classColour(name, "text"))
            .find(Boolean)
          return surface && surface === text && !classes.includes("forced-colors:")
        }),
    )
    expect(lostClasses).toEqual([])
  })

  // Pushed on, the cap ran into the end of its slot.
  it("leaves as much slot beside a switch that is on as beside one that is off", () => {
    const markup = readFileSync(path.join(repoRoot, "components/ui/switch.tsx"), "utf8")
    const size = (utility: string, near: string) => Number(markup.match(new RegExp(`"[^"]*${near}[^"]* ${utility}-(\\d+)`))?.[1]) * 4
    const border = Number(globalsCss.match(/\.switch-slot \{[^}]*border: (\d+)px/)?.[1])
    const travel = Number(globalsCss.match(/\.switch-cap\[data-state="checked"\] \{\s*transform: translateX\(([\d.]+)rem\)/)?.[1]) * 16
    expect(travel).toBe(size("w", "switch-slot") - 2 * border - 2 * size("p", "switch-slot") - size("w", "switch-cap"))
  })

  // Its mask cuts off a focus ring and an underline, and would thin out the
  // cap or the glass along with the lettering on it.
  it("inks the words on a control, never the control or a link", () => {
    const inked = markupFiles.flatMap((file) =>
      [...readFileSync(path.join(repoRoot, file), "utf8").matchAll(/<([\w.]+)\b(?:[^<>]|=>)*?["\s]ink[\s"][^<>]*>/g)].map(
        ([tag, name]) => ({ file, name, tag }),
      ),
    )
    expect(inked.length).toBeGreaterThan(15)
    expect(
      inked.filter(({ name, tag }) => /^(?:a|button|input|Button|SelectPrimitive\.(?:Trigger|Item))$/.test(name) || /text-link|"key|\blens\b/.test(tag)),
    ).toEqual([])
  })

  // In px, a larger default font size in the browser leaves two columns of
  // large text in a space that no longer holds them.
  it("switches layouts at widths that follow the reader's font size", () => {
    expect(globalsCss).not.toMatch(/(?:min|max)-width: [\d.]+px/)
  })
})

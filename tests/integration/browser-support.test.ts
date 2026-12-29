// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { beforeAll, describe, expect, it } from "vitest"
import astroConfig from "@/astro.config.mjs"

// ----------------------------------------------------------------
// What the build does to the stylesheet, checked on its output: the source can
// be right and the file browsers receive still wrong.
// ----------------------------------------------------------------

const repoRoot = path.resolve(import.meta.dirname, "../..")

interface BuildOutput {
  output: { type: string; fileName: string; source?: string | Uint8Array }[]
}

/** The Vite that Astro builds with, so the test cannot check another version. */
const loadAstroVite = async (): Promise<{ build: (config: object) => Promise<BuildOutput> }> => {
  const astroEntry = createRequire(import.meta.url).resolve("astro")
  return import(pathToFileURL(createRequire(astroEntry).resolve("vite")).href)
}

describe("built stylesheet", () => {
  let css = ""

  beforeAll(async () => {
    const { build } = await loadAstroVite()
    const { output } = await build({
      root: repoRoot,
      configFile: false,
      logLevel: "silent",
      plugins: astroConfig.vite?.plugins,
      css: astroConfig.vite?.css,
      build: {
        ...astroConfig.vite?.build,
        write: false,
        rollupOptions: { input: path.join(repoRoot, "src/styles/globals.css") },
      },
    })
    css = output
      .filter((file) => file.fileName.endsWith(".css"))
      .map((file) => String(file.source))
      .join("")
    expect(css).toContain(".unit")
  }, 30_000)

  it("adds the prefix Safari needs to stop taps selecting text", () => {
    expect(css).toMatch(/-webkit-user-select:none;user-select:none/)
  })

  it("keeps the 100vh fallback for browsers without svh", () => {
    expect(css).toMatch(/min-height:100vh;[^}]*min-height:100svh/)
  })

  it("flattens cascade layers, which older browsers skip whole", () => {
    expect(css).not.toContain("@layer")
  })

  it("keeps the layer order once flattened, so a utility still beats a component", () => {
    // `.lens` sets a colour and comes later in the file than the utilities.
    const strengthOf = (selector: string): number => {
      const [rule] = new RegExp(`\\${selector}((?::not\\(#\\\\#\\))*)\\{`).exec(css) ?? []
      if (!rule) throw new Error(`${selector} is not in the built stylesheet`)
      return rule.split(":not(").length
    }
    expect(strengthOf(".text-xl")).toBeGreaterThan(strengthOf(".lens"))
  })

  it("moves and sizes things only in ways the oldest browsers understand", () => {
    // Chrome gained the translate, rotate and scale properties in 104, and
    // Safari gained aspect-ratio in 15. Use transform, and a width and height.
    expect(css).not.toMatch(/[{;](?:translate|rotate|scale|aspect-ratio):/)
  })

  it("gives every conic gradient a fallback for Firefox before 83", () => {
    // There are none now that the metal is in pictures. This is for any that come
    // back, and the first line fails if the search ever stops finding them.
    const rules = css.match(/[^{}]+\{[^{}]*conic-gradient[^{}]*\}/g) ?? []
    expect(rules.length > 0).toBe(css.includes("conic-gradient"))
    for (const rule of rules) {
      expect(rule).toMatch(/background(?:-image)?:(?:(?!conic)[^;])+;background(?:-image)?:[^;]*conic-gradient/)
    }
  })

  it("lights and presses the parts without lifting them onto layers of their own", () => {
    // To fade opacity or transform, a browser draws the part and whatever it
    // overlaps apart from the page. In Safari a tap made the pad vanish and come
    // back grey, because its grain was blended with what was under it, and
    // redrew the minus key, which the pad's glow reaches.
    expect(css).not.toMatch(/mix-blend-mode/)
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => /\.(?:pad|key|step|lamp|dial)\b/.test(selector))
    expect(rules.length).toBeGreaterThan(20)
    for (const [, selector, body] of rules) {
      expect(body, selector).not.toMatch(/transition(?:-property)?:[^;]*\b(?:opacity|transform|all)\b/)
      expect(body, selector).not.toMatch(/will-change|translateZ|translate3d|scale\(/)
    }
    expect(css).toMatch(/@property --shown\s*\{[^}]*syntax:\s*["']<number>["']/)
    expect(css).not.toMatch(/@keyframes [\w-]+\{[^@]*opacity/)
  })

  it("loses no value on the way through the minifier", () => {
    // It writes "border-image: none" as "border-image:", which browsers drop,
    // so the pictures stayed on in Windows High Contrast.
    expect(css.match(/[{;](?!--)[a-z-]+:(?=[;}])/g) ?? []).toEqual([])
  })

  it("ships every picture of a part, and leaves the panel usable without them", () => {
    // Safari 14.1 has no WebP before macOS Big Sur. There a part falls back to
    // the plain colour under its picture, so each one needs a colour of its own.
    const source = readFileSync(path.join(repoRoot, "src/styles/globals.css"), "utf8")
    const used = new Set([...source.matchAll(/assets\/panel\/([\w-]+\.(?:webp|png))/g)].map(([, file]) => file))
    expect([...used].sort()).toEqual(readdirSync(path.join(repoRoot, "src/assets/panel")).sort())
    expect(css).not.toContain("assets/panel/")

    const [normal] = source.split("@media (forced-colors: active)")
    for (const part of ["unit", "stripes", "screw", "lens", "switch-slot", "bezel", "dial", "lamp", "key", "pad", "knob", "switch-cap", "meter-cover", "grille", "scoop", "tray"]) {
      const rule = normal.match(new RegExp(`^ {2}\\.${part}(?:,[^{]*)? \\{([^}]*)\\}`, "m"))?.[1] ?? ""
      expect(rule, part).toMatch(/background:[^;]*(?:gradient\(|var\(--|#[0-9a-f]{6})/)
    }
  })

  it("writes media queries Safari 14 can read", () => {
    expect(css).toMatch(/@media \(min-width:/)
    expect(css).not.toMatch(/@media[^{]*[<>]=?/)
    // Tailwind's max-* variants build to this. Chrome before 104 and Safari
    // before 16.4 skip the rule, which broke the 320px layout on those phones.
    expect(css).not.toMatch(/@media[^{]*not \(/)
  })
})

describe("ornament glyphs", () => {
  /** A glyph that is also an emoji, not followed by U+FE0E or its escape. */
  const BARE_EMOJI = /[^\p{ASCII}](?<=\p{Emoji})(?!\uFE0E|\\uFE0E)/gu

  it.each([
    ["bare", "<span>\u25B6</span>", 1],
    ["followed by the selector itself", "<span>\u25B6\uFE0E</span>", 0],
    ["followed by its escape", '"\u25B6\\uFE0E"', 0],
  ])("tells a glyph that is %s", (_, source, count) => {
    expect(source.match(BARE_EMOJI) ?? []).toHaveLength(count)
  })

  it("asks for the text form of every glyph that is also an emoji", () => {
    // iOS, Android and Samsung Internet draw a bare U+2733 or U+25B6 as a
    // colour emoji. U+FE0E asks for the text form.
    const componentFiles = readdirSync(path.join(repoRoot, "components"), { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx"))
      .map((file) => path.join(repoRoot, "components", file))

    const bare = componentFiles.flatMap((file) =>
      (readFileSync(file, "utf8").match(BARE_EMOJI) ?? []).map((glyph) => `${path.relative(repoRoot, file)}: ${glyph}`),
    )
    expect(bare).toEqual([])
  })
})

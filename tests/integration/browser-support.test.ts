// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { beforeAll, describe, expect, it } from "vitest"
import astroConfig from "@/astro.config.mjs"

// ----------------------------------------------------------------
// What the build does to the stylesheet, checked on its output: each of these
// was right in globals.css and wrong in the file browsers received.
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
    expect(css).toContain(".ac-screen")
  }, 30_000)

  it("keeps the standard backdrop-filter beside the prefixed one", () => {
    // Chrome and Firefox read only the standard property.
    const bloom = /\.ac-bloom\{[^}]*\}/.exec(css)?.[0] ?? ""
    expect(bloom).toContain("-webkit-backdrop-filter:")
    expect(bloom).toMatch(/[;{]backdrop-filter:/)
  })

  it("keeps the 100vh fallback for browsers without svh", () => {
    const screen = /\.ac-screen\{[^}]*\}/.exec(css)?.[0] ?? ""
    expect(screen).toMatch(/min-height:100vh.*min-height:100svh/)
  })

  it("writes media queries Safari 15 can read", () => {
    expect(css).toMatch(/@media \(min-width:/)
    expect(css).not.toMatch(/@media[^{]*[<>]=?/)
  })
})

describe("ornament glyphs", () => {
  it("asks for the text form of every glyph that is also an emoji", () => {
    // iOS, Android and Samsung Internet draw a bare U+2733 or U+25B6 as a
    // colour emoji. U+FE0E asks for the text form.
    const componentFiles = readdirSync(path.join(repoRoot, "components"), { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx"))
      .map((file) => path.join(repoRoot, "components", file))

    const bare = componentFiles.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/[^\p{ASCII}](?<=\p{Emoji})(?!\\uFE0E)/gu)].map(
        (match) => `${path.relative(repoRoot, file)}: ${match[0]}`,
      ),
    )
    expect(bare).toEqual([])
  })
})

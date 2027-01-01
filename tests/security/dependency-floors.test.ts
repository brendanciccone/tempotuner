import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

// ----------------------------------------------------------------
// Dependabot alerts #79 and #80 were both closed by flooring `browserslist` at
// 4.28.7 through a pnpm override, not by changing any code in this repo. That
// makes the fix invisible to every other test here: a regenerated lockfile, a
// dropped override or a resolution that quietly lands below the floor would
// reintroduce both bugs with nothing failing.
//
// These assert the resolved dependency's behaviour rather than the version
// string alone, so they fail on the actual defect rather than on bookkeeping.
// ----------------------------------------------------------------

const require = createRequire(import.meta.url)

type BrowserslistNodeModule = {
  getStat: (
    opts: { stats?: unknown },
    data: Record<string, { versions: string[] }>
  ) => Record<string, unknown> | undefined
}

const browserslistNode = require("browserslist/node.js") as BrowserslistNodeModule

// caniuse-style data, standing in for the real `browserslist.data`. It has no
// own "__proto__" key, which is the whole point: the pre-fix lookup found one
// anyway by walking the prototype chain.
const browserData = { chrome: { versions: ["1.0"] } }

// A custom browserslist-stats.json is read with JSON.parse, which is the only
// way "__proto__" becomes a real own, enumerable property that for..in walks.
// The key has to be in the JSON *text*: `{ __proto__: … }` in an object literal
// sets the prototype instead of defining a key, so building the payload that
// way and stringifying it would silently test nothing.
const statsWithProtoKey = (versions: Record<string, number>) =>
  JSON.parse(`{"__proto__":${JSON.stringify(versions)},"chrome":{"1.0":50}}`) as unknown

describe("browserslist normalizeStats (GHSA / Dependabot #80)", () => {
  it("does not crash on a __proto__ key in custom stats", () => {
    // Pre-fix: `data["__proto__"]` resolved to Object.prototype — truthy, so
    // the branch was taken — and `.versions` was undefined, throwing
    // "Cannot read properties of undefined (reading 'length')" out of the build.
    expect(() =>
      browserslistNode.getStat({ stats: statsWithProtoKey({ "1.0": 100 }) }, browserData)
    ).not.toThrow()
  })

  it("stores __proto__ as an own property instead of writing the prototype", () => {
    // Two versions steers past the branch above and onto `normalized[i] = stats[i]`,
    // which pre-fix invoked the __proto__ setter and swapped the result's
    // prototype for attacker-supplied data rather than storing a key under it.
    const normalized = browserslistNode.getStat(
      { stats: statsWithProtoKey({ "1.0": 1, "2.0": 2 }) },
      browserData
    )

    expect(normalized).toBeDefined()
    expect(Object.getPrototypeOf(normalized)).toBeNull()
    expect(Object.prototype.hasOwnProperty.call(normalized, "__proto__")).toBe(true)
  })

  it("leaves Object.prototype untouched", () => {
    browserslistNode.getStat({ stats: statsWithProtoKey({ "1.0": 1, "2.0": 2 }) }, browserData)

    expect(Object.getPrototypeOf({})).toBe(Object.prototype)
    expect(({} as Record<string, unknown>)["1.0"]).toBeUndefined()
  })

  it("still normalises ordinary browsers", () => {
    const normalized = browserslistNode.getStat(
      { stats: JSON.parse('{"chrome":{"1.0":50}}') },
      browserData
    )

    expect(normalized).toMatchObject({ chrome: { "1.0": 50 } })
  })
})

describe("browserslist query cache (GHSA / Dependabot #79)", () => {
  // The caches are module-private, so there is no non-flaky way to assert the
  // 500-entry FIFO bound from outside — a memory-growth test would measure the
  // GC as much as the cache. The version floor is the assertion instead: 4.28.7
  // is the release that replaced both unbounded object caches with capped Maps,
  // and the behavioural tests above prove that floor is the one installed.
  it("resolves at or above the 4.28.7 floor", () => {
    const { version } = require("browserslist/package.json") as { version: string }
    const [major, minor, patch] = version.split(".").map(Number)

    expect(major).toBe(4)
    expect(minor * 1000 + patch).toBeGreaterThanOrEqual(28 * 1000 + 7)
  })
})

// ----------------------------------------------------------------
// The September 2026 floors — Next.js 16.3.3+ (retired with the dependency;
// see the end of this block), sharp 0.35.4+, js-yaml 4.3.2+ —
// have the same shape as the browserslist one above: two of them live in
// `pnpm.overrides` and the third is a pinned version, so nothing this repo owns
// changes and no other test here would notice a regression.
//
// Unlike browserslist there is no behaviour to drive from a test. Both Next.js
// advisories need a running server (the Windows path handler, the AVIF branch of
// the Image Optimization API) that the static export does not emit, and the
// sharp advisory is a libheif defect in a native binary. The floor is the
// assertion, so these guard the comparison itself as well as the versions: the
// mistake this PR started from was reading 16.2.12 as patched when the fix
// landed in 16.3.3, which any comparison that stops at the patch number accepts.
//
// The October 2026 floors follow the same pattern: next moves to 16.3.6 for the
// next/og ImageResponse RCE (not imported anywhere here, but the floor holds
// regardless), and undici and brace-expansion are overrides on dev-only
// transitives — undici via jsdom, brace-expansion via eslint's minimatch.
// A second October batch raises sharp to 0.35.5 for a librsvg defect
// (GHSA-wq5f-xc86-pv6w, reached via wrangler → miniflare) and floors
// source-map-js at 1.2.2 for an event-loop DoS in indexed source-map section
// offsets (GHSA-68fv-2mgg-jv7q, reached via @tailwindcss/vite). Both are
// build- or dev-only, and both are overrides.
// A third October batch floors vite at 8.3.3 through the existing override:
// vite bundles launch-editor into its own dist rather than depending on it, so
// the three launch-editor advisories are filed against vite and there is no
// launch-editor entry in the lockfile to override. Each of the five vite
// advisories was backported per minor (8.1.6, 8.2.4, 8.3.3), so a floor at the
// lowest backport would accept the unpatched 8.2.3 and 8.3.2; the floor is the
// patch on the minor the override pins instead. @vitest/mocker is floored at
// 5.0.3 by raising vitest itself, since vitest pins its mocker exactly. Both
// are test-runner only and never reach the static export.
//
// Next.js is no longer a dependency — the site moved to Astro — so its floor
// went with it. The 16.x pairs in the comparison tests below stay: they are
// still the clearest case of a higher patch sitting on an unpatched minor. vite
// is now Astro's build tool as well as vitest's, which raises the stakes on
// that floor but does not change it.
//
// In November 2026 the overrides moved from package.json to
// pnpm-workspace.yaml and shrank to the ones a parent's own range still needs:
// sharp and undici under miniflare, minimatch under typescript-estree. The
// other floors below now hold through the lockfile alone, which is what these
// tests read, so they still catch a regression.
//
// December 2026 added four more overrides, each with a floor below: ws under
// miniflare, cross-spawn, minimatch 11.x and css-what. The November three went,
// because miniflare and typescript-estree now ask for patched versions themselves.
//
// January 2027 dropped the minimatch override, which had come to pin 11.0.10
// while later advisories were fixed above it, and raised js-yaml to 4.3.3. Both
// are lint-only and hold through the lockfile.
// ----------------------------------------------------------------

// Resolved from the cwd rather than from `import.meta.url`: the jsdom
// environment hands modules a non-`file:` URL, which readFileSync rejects.
// Vitest runs from the directory holding vitest.config.ts, which is the root.
const lockfile = readFileSync(resolve(process.cwd(), "pnpm-lock.yaml"), "utf8")

// pnpm writes concrete versions as `  name@1.2.3:` under `packages:` and as
// `  name@1.2.3(peer@4.5.6):` under `snapshots:`. Ranges in the `overrides:`
// block ("^4.3.2") carry no patch triple after the `@`, so they never match.
// Scoped names are single-quoted (`  '@scope/name@1.2.3':`) because YAML keys
// cannot start with `@`, so the quote is optional on both sides.
const lockedVersionsOf = (name: string) => {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const entries = lockfile.matchAll(new RegExp(`^ {2}'?${escaped}@(\\d+\\.\\d+\\.\\d+)[:(']`, "gm"))

  return [...new Set([...entries].map(([, version]) => version))]
}

const isAtLeast = (version: string, floor: string) => {
  const parts = version.split(".").map(Number)
  const floorParts = floor.split(".").map(Number)

  for (let i = 0; i < 3; i += 1) {
    if (parts[i] !== floorParts[i]) return parts[i] > floorParts[i]
  }

  return true
}

describe("patched-release comparison", () => {
  // A guard that cannot fail is worse than no guard. 16.2.12 vs 16.3.3 is the
  // case that matters: the higher patch number sits on the unpatched minor.
  it("reads a higher patch on a lower minor as below the floor", () => {
    expect(isAtLeast("16.2.12", "16.3.3")).toBe(false)
    expect(isAtLeast("16.3.3", "16.3.3")).toBe(true)
    expect(isAtLeast("16.3.4", "16.3.3")).toBe(true)
  })

  it("rejects the release immediately below each floor", () => {
    expect(isAtLeast("0.35.3", "0.35.4")).toBe(false)
    expect(isAtLeast("4.3.2", "4.3.3")).toBe(false)
    expect(isAtLeast("4.28.6", "4.28.7")).toBe(false)
    expect(isAtLeast("16.3.5", "16.3.6")).toBe(false)
    expect(isAtLeast("7.29.0", "7.29.1")).toBe(false)
    expect(isAtLeast("1.1.20", "1.1.21")).toBe(false)
    expect(isAtLeast("5.0.11", "5.0.12")).toBe(false)
    expect(isAtLeast("0.35.4", "0.35.5")).toBe(false)
    expect(isAtLeast("1.2.1", "1.2.2")).toBe(false)
    expect(isAtLeast("8.3.2", "8.3.3")).toBe(false)
    expect(isAtLeast("8.2.3", "8.3.3")).toBe(false)
    expect(isAtLeast("5.0.2", "5.0.3")).toBe(false)
    expect(isAtLeast("8.22.9", "8.23.0")).toBe(false)
    expect(isAtLeast("7.1.0", "7.1.1")).toBe(false)
    expect(isAtLeast("11.0.24", "11.0.25")).toBe(false)
    expect(isAtLeast("4.0.2", "4.1.0")).toBe(false)
  })
})

describe.each([
  // 0.35.4 closed GHSA-rgj7-g3m4-5g8c (libheif); 0.35.5 raised the floor for
  // GHSA-wq5f-xc86-pv6w (librsvg).
  { name: "sharp", floor: "0.35.5", advisories: "GHSA-rgj7-g3m4-5g8c, GHSA-wq5f-xc86-pv6w" },
  { name: "js-yaml", floor: "4.3.3", advisories: "GHSA-2883-xcg3-v3hh, GHSA-2xrw-5p2q-h55j" },
  { name: "source-map-js", floor: "1.2.2", advisories: "GHSA-68fv-2mgg-jv7q" },
  // GHSA-587h-7wmj-h5pm, GHSA-698v-4r3x-3vcv and GHSA-r825-w8mm-5pxw are the
  // bundled launch-editor defects; the other two are vite's own dev server.
  {
    name: "vite",
    floor: "8.3.3",
    advisories:
      "GHSA-587h-7wmj-h5pm, GHSA-698v-4r3x-3vcv, GHSA-r825-w8mm-5pxw, GHSA-rq7h-c2jc-7f22, GHSA-9jrq-w75r-8gcw",
  },
  { name: "@vitest/mocker", floor: "5.0.3", advisories: "GHSA-qxg6-89mg-rqv8, GHSA-xp26-3454-mjgp" },
  {
    // 7.30.1 is the floor for GHSA-4w7w-5xrc-9h26 and the advisories published with it.
    name: "undici",
    floor: "7.30.1",
    advisories:
      "GHSA-4w7w-5xrc-9h26, GHSA-rfgv-xxqx-mfg5, GHSA-w293-vg96-wgc3, GHSA-3wwx-pv8p-q78v, GHSA-pmjh-fq2x-6v4x, GHSA-3xpg-4rpp-hhhm, GHSA-2jfj-6hjv-fm6j, GHSA-rx4f-c7p8-82vq, GHSA-r53p-7pc4-xj5r, GHSA-2gqq-gqf2-x968, GHSA-8436-99hf-9mmv",
  },
  // All three held by overrides in pnpm-workspace.yaml: miniflare pins ws 8.21.0,
  // cross-spawn's dependents accept 7.0.6, and svgo and css-select accept css-what 7.
  { name: "ws", floor: "8.23.0", advisories: "GHSA-37g9-w4hg-h9qr" },
  {
    name: "cross-spawn",
    floor: "7.1.1",
    advisories: "GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f",
  },
  {
    name: "css-what",
    floor: "8.1.0",
    advisories: "GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff",
  },
  // Held by the css-select override: svgo asks for css-select 6, which brings domutils 3.
  { name: "domutils", floor: "4.1.0", advisories: "GHSA-qx47-vpjg-465w" },
])("$name floor ($advisories)", ({ name, floor }) => {
  // A rename or a dropped dependency would leave the version assertion below
  // with nothing to iterate, passing while the floor went unchecked.
  it("appears in the lockfile", () => {
    expect(lockedVersionsOf(name).length).toBeGreaterThan(0)
  })

  it(`resolves every entry at or above ${floor}`, () => {
    const belowFloor = lockedVersionsOf(name).filter((version) => !isAtLeast(version, floor))

    expect(belowFloor).toEqual([])
  })
})

// ----------------------------------------------------------------
// brace-expansion is the one floor that cannot be a single version. eslint's
// minimatch resolves the 1.x line and typescript-estree's resolves 5.x, and
// GHSA-q2hr-2g5m-vwhr, GHSA-qhr7-859c-m2p7 and GHSA-6j4f-fj2g-mc7p were each
// patched separately on every maintained major. Comparing 1.1.21 against a 5.x
// floor would always fail, and comparing 5.0.9 against a 1.x floor would always
// pass, so each entry is held to the floor of its own major.
// ----------------------------------------------------------------

const braceExpansionFloors: Record<number, string> = {
  1: "1.1.21",
  2: "2.1.7",
  3: "3.0.9",
  5: "5.0.12",
}

describe("brace-expansion floors (GHSA-q2hr-2g5m-vwhr, GHSA-qhr7-859c-m2p7, GHSA-6j4f-fj2g-mc7p)", () => {
  it("appears in the lockfile", () => {
    expect(lockedVersionsOf("brace-expansion").length).toBeGreaterThan(0)
  })

  it("resolves every entry at or above the floor for its major", () => {
    // 4.x has no patched release at all, and a major newer than 5 has not been
    // assessed, so an entry with no floor fails rather than passing unchecked.
    const belowFloor = lockedVersionsOf("brace-expansion").filter((version) => {
      const floor = braceExpansionFloors[Number(version.split(".")[0])]

      return floor === undefined || !isAtLeast(version, floor)
    })

    expect(belowFloor).toEqual([])
  })
})

// ----------------------------------------------------------------
// minimatch also has two majors in the tree. These advisories affect only the
// 11.x line, and eslint's own minimatch stays on 3.x, which they do not cover,
// so the floor applies to the 11.x entries alone.
// ----------------------------------------------------------------

const minimatch11Floor = "11.0.25"

describe("minimatch 11.x floor (GHSA-3924-r96c-gp9w, GHSA-2mvf-44v5-7m6v, GHSA-49wm-jrhm-7jr8, GHSA-p9q2-3w37-w9wr)", () => {
  const locked11 = lockedVersionsOf("minimatch").filter((version) => version.startsWith("11."))

  it("appears in the lockfile", () => {
    expect(locked11.length).toBeGreaterThan(0)
  })

  it(`resolves every 11.x entry at or above ${minimatch11Floor}`, () => {
    expect(locked11.filter((version) => !isAtLeast(version, minimatch11Floor))).toEqual([])
  })
})

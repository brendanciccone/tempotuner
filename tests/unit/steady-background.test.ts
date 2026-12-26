import { describe, expect, it } from "vitest"
import { BACKGROUND_AFTER_MS, BACKGROUND_MAX_LEVEL, SteadyBackground } from "@/utils/steady-background"

const FRAME_MS = 35
const HUM = 0.002

/** Feed frames for `ms` and return the verdict on the last one. */
const feed = (background: SteadyBackground, clock: { now: number }, ms: number, level: (t: number) => number) => {
  let verdict = false
  for (let t = 0; t <= ms; t += FRAME_MS) {
    verdict = background.absorbs(level(t), true, (clock.now += FRAME_MS))
  }
  return verdict
}

describe("SteadyBackground", () => {
  it("takes a quiet tone that never changes for background, but not at once", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    // A little wobble, as real hum has.
    const hum = (t: number) => HUM * (1 + 0.15 * Math.sin(t))
    expect(feed(background, clock, BACKGROUND_AFTER_MS / 2, hum)).toBe(false)
    expect(feed(background, clock, BACKGROUND_AFTER_MS, hum)).toBe(true)
  })

  it("learns faint hum whose pitch is lost in noise now and then", () => {
    const background = new SteadyBackground()
    let verdict = false
    for (let frame = 0; frame * FRAME_MS <= BACKGROUND_AFTER_MS * 1.5; frame++) {
      verdict = background.absorbs(HUM, frame % 5 !== 0, frame * FRAME_MS)
    }
    expect(verdict).toBe(true)
  })

  it("lets a note through over learned hum, and lets go once the hum stops", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, BACKGROUND_AFTER_MS * 2, () => HUM)
    expect(feed(background, clock, 500, () => HUM * 3)).toBe(false)
    expect(feed(background, clock, 500, () => HUM)).toBe(true)
    feed(background, clock, 100, () => HUM / 10)
    expect(feed(background, clock, 500, () => HUM)).toBe(false)
  })

  it("never takes a fading string for background", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    // 3 dB a second: a bass string's slow tail.
    const string = (t: number) => 0.005 * 10 ** ((-3 * t) / 20000)
    for (let t = 0; t < 12000; t += FRAME_MS) {
      expect(background.absorbs(string(t), true, (clock.now += FRAME_MS))).toBe(false)
    }
  })

  it("never takes a held note at playing level for background", () => {
    const background = new SteadyBackground()
    expect(feed(background, { now: 0 }, BACKGROUND_AFTER_MS * 4, () => BACKGROUND_MAX_LEVEL * 1.1)).toBe(false)
  })
})

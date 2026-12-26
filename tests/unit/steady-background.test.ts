import { describe, expect, it } from "vitest"
import {
  BACKGROUND_AFTER_MS,
  BACKGROUND_MAX_LEVEL,
  STARTED_BACKGROUND_AFTER_MS,
  SteadyBackground,
} from "@/utils/steady-background"

const FRAME_MS = 35
const HUM = 0.002
const QUIET_ROOM = 0.0004
const MAINS = 50

/** Feed frames for `ms` and return the verdict on the last one. */
const feed = (
  background: SteadyBackground,
  clock: { now: number },
  ms: number,
  level: (t: number) => number,
  pitch: (t: number) => number = () => MAINS,
) => {
  let verdict = false
  for (let t = 0; t <= ms; t += FRAME_MS) {
    verdict = background.absorbs(level(t), pitch(t), (clock.now += FRAME_MS))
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
      // Lost, read two semitones off, or read at a third of its pitch.
      const pitch = frame % 5 === 0 ? 0 : frame % 7 === 0 ? MAINS * 1.12 : frame % 11 === 0 ? MAINS / 3 : MAINS
      verdict = background.absorbs(HUM, pitch, frame * FRAME_MS)
    }
    expect(verdict).toBe(true)
  })

  // Regression: only the level was compared, so a soft tune at an even level
  // went blank after eight seconds and stayed blank.
  it("never takes a soft tune for background, however even its level", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    const scale = [0, 2, 4, 5, 7, 9, 11, 12].map((semitone) => 262 * 2 ** (semitone / 12))
    for (let note = 0; note < 30; note++) {
      expect(feed(background, clock, 1000, () => HUM, () => scale[note % scale.length])).toBe(false)
    }
  })

  it("shows the next soft note after one held long enough to be learned", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    expect(feed(background, clock, BACKGROUND_AFTER_MS * 1.5, () => HUM, () => 440)).toBe(true)
    expect(feed(background, clock, 1000, () => HUM, () => 494)).toBe(false)
  })

  // Regression: a soft note held on a flute, a bow or a pitch pipe went blank
  // after eight seconds, though it was still sounding.
  it("keeps showing a soft note that started in a quiet room, however steady", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, 3000, () => QUIET_ROOM, () => 0)
    for (let t = 0; t < 45000; t += FRAME_MS) {
      expect(background.absorbs(HUM, 440, (clock.now += FRAME_MS))).toBe(false)
    }
  })

  it("learns a fridge that switches itself on, in the end", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, 3000, () => QUIET_ROOM, () => 0)
    expect(feed(background, clock, STARTED_BACKGROUND_AFTER_MS * 1.1, () => HUM)).toBe(true)
  })

  // Regression: every note restarted the long wait, so hum that began after the
  // page was opened stayed on the panel for as long as someone was playing.
  it("learns hum that starts late, though someone keeps playing over it", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, 3000, () => QUIET_ROOM, () => 0)
    for (let pluck = 0; pluck < 6; pluck++) {
      feed(background, clock, 2000, () => 0.03, () => 196)
      feed(background, clock, 13000, () => HUM)
    }
    expect(feed(background, clock, 1000, () => HUM)).toBe(true)
  })

  it("learns hum in the usual time when the microphone fades in", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, 700, (t) => (HUM * (t + 1)) / 700)
    expect(feed(background, clock, BACKGROUND_AFTER_MS * 1.2, () => HUM)).toBe(true)
  })

  // Regression: a moment without sound passed for a quiet room, so the hum that
  // came back was taken for a new tone. The filter in front of the analyser
  // rings on, so what it hands over is next to nothing but never quite zero.
  it.each([70, 300, 3000])("learns hum again in the usual time after the microphone cuts out for %s ms", (gap) => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, BACKGROUND_AFTER_MS * 1.5, () => HUM)
    // The analyser hands over the last 170 ms, so a cut empties it bit by bit.
    feed(background, clock, 140, (t) => HUM * (1 - t / 160))
    feed(background, clock, gap, (t) => HUM * 10 ** (-5 - t / 100), () => 0)
    feed(background, clock, 140, (t) => (HUM * (t + 20)) / 160)
    expect(feed(background, clock, BACKGROUND_AFTER_MS * 1.2, () => HUM)).toBe(true)
  })

  it("learns hum again in the usual time after it is turned up", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, BACKGROUND_AFTER_MS * 1.5, () => HUM)
    expect(feed(background, clock, 1000, () => HUM * 2.2)).toBe(false)
    expect(feed(background, clock, BACKGROUND_AFTER_MS * 1.2, () => HUM * 2.2)).toBe(true)
  })

  it("forgets how quiet the room was while it was not listening", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, 3000, () => QUIET_ROOM, () => 0)
    background.pause()
    expect(feed(background, clock, BACKGROUND_AFTER_MS * 1.2, () => HUM)).toBe(true)
  })

  // Regression: one frame of the note's end, near enough to the hum's level,
  // was enough for the whole note to be learned, and it never showed again.
  it.each([1.6, 2.2])("shows a soft note held over learned hum, and shows it again, at %s times its level", (times) => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, BACKGROUND_AFTER_MS * 1.5, () => HUM)
    for (let hold = 0; hold < 2; hold++) {
      expect(feed(background, clock, 12000, () => HUM * times, () => 880)).toBe(false)
      feed(background, clock, 210, (t) => HUM * (times - ((times - 1) * t) / 210), () => 880)
      expect(feed(background, clock, 3000, () => HUM)).toBe(true)
    }
  })

  it("keeps showing a soft note that follows another without a gap", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, BACKGROUND_AFTER_MS * 1.5, () => HUM, () => 440)
    expect(feed(background, clock, BACKGROUND_AFTER_MS * 2, () => HUM, () => 494)).toBe(false)
  })

  // Regression: multiples of the hum's pitch counted as hum.
  it.each([2, 3, 4, 0.5])("lets through a note at %s times the pitch of the hum", (ratio) => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    expect(feed(background, clock, BACKGROUND_AFTER_MS * 1.5, () => HUM, () => 440)).toBe(true)
    expect(feed(background, clock, 1000, () => HUM, () => 440 * ratio)).toBe(false)
  })

  it("does not count time spent not listening", () => {
    const background = new SteadyBackground()
    const clock = { now: 0 }
    feed(background, clock, BACKGROUND_AFTER_MS / 2, () => HUM)
    background.pause()
    clock.now += BACKGROUND_AFTER_MS
    expect(feed(background, clock, BACKGROUND_AFTER_MS / 2, () => HUM)).toBe(false)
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
      expect(background.absorbs(string(t), 41.2, (clock.now += FRAME_MS))).toBe(false)
    }
  })

  it("never takes a held note at playing level for background", () => {
    const background = new SteadyBackground()
    expect(feed(background, { now: 0 }, BACKGROUND_AFTER_MS * 4, () => BACKGROUND_MAX_LEVEL * 1.1)).toBe(false)
  })
})

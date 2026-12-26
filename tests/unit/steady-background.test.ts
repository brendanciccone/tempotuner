import { describe, expect, it } from "vitest"
import { BACKGROUND_AFTER_MS, BACKGROUND_MAX_LEVEL, MEMORY_MS, SteadyBackground } from "@/utils/steady-background"

const FRAME_MS = 35
const HUM = 0.002
const QUIET_ROOM = 0.0004
const MAINS = 50
/** Long enough to learn hum from a fresh start. */
const LEARN_MS = BACKGROUND_AFTER_MS * 1.2

/** One room and one clock: each call feeds frames for `ms` and returns the verdict on each. */
const listen = () => {
  const background = new SteadyBackground()
  let now = 0
  const feed = (
    ms: number,
    level: number | ((t: number) => number),
    pitch: number | ((t: number) => number) = MAINS,
  ): boolean[] => {
    const verdicts: boolean[] = []
    for (let t = 0; t < ms; t += FRAME_MS) {
      now += FRAME_MS
      const at = (value: number | ((t: number) => number)) => (typeof value === "number" ? value : value(t))
      verdicts.push(background.absorbs(at(level), at(pitch), now))
    }
    return verdicts
  }
  const skip = (ms: number) => {
    background.pause()
    now += ms
  }
  return { feed, skip }
}

const last = (verdicts: boolean[]) => verdicts[verdicts.length - 1]
const always = (verdicts: boolean[]) => verdicts.every(Boolean)
const never = (verdicts: boolean[]) => !verdicts.some(Boolean)

describe("SteadyBackground: hum", () => {
  it("is hidden once it has been there a while, but not at once", () => {
    const { feed } = listen()
    // A little wobble, as real hum has.
    const hum = (t: number) => HUM * (1 + 0.15 * Math.sin(t))
    expect(never(feed(BACKGROUND_AFTER_MS, hum))).toBe(true)
    feed(LEARN_MS - BACKGROUND_AFTER_MS, hum)
    expect(always(feed(MEMORY_MS * 2, hum))).toBe(true)
  })

  it("is hidden when faint, its pitch lost in noise now and then", () => {
    const { feed } = listen()
    // Lost, read two semitones off, or read at a third of its pitch.
    const pitch = (t: number) => {
      const frame = Math.round(t / FRAME_MS)
      return frame % 5 === 0 ? 0 : frame % 7 === 0 ? MAINS * 1.12 : frame % 11 === 0 ? MAINS / 3 : MAINS
    }
    // Only the frames that read right count, so it takes a little longer.
    feed(LEARN_MS * 1.6, HUM, pitch)
    expect(always(feed(35, HUM))).toBe(true)
  })

  // Regression: only eight seconds in a row counted, so someone playing kept it
  // on the panel for good.
  it("is hidden between notes, however often someone plays", () => {
    const { feed } = listen()
    for (let pluck = 0; pluck < 8; pluck++) {
      feed(2000, 0.03, 196)
      feed(2000, HUM)
    }
    feed(2000, 0.03, 196)
    expect(always(feed(2000, HUM))).toBe(true)
  })

  it("is hidden in the end when it starts late, though someone keeps playing", () => {
    const { feed } = listen()
    feed(3000, QUIET_ROOM, 0)
    for (let pluck = 0; pluck < 5; pluck++) {
      feed(2000, 0.03, 196)
      feed(13000, HUM)
    }
    expect(always(feed(1000, HUM))).toBe(true)
  })

  it("is hidden again soon after it gets louder, as when the phone moves nearer", () => {
    const { feed } = listen()
    feed(LEARN_MS, HUM)
    feed(LEARN_MS, HUM * 2.2)
    expect(always(feed(MEMORY_MS / 2, HUM * 2.2))).toBe(true)
  })

  // Regression: a drift of a quarter semitone made it a new tone, and it showed
  // for a minute.
  it("stays hidden while a fan warms up and its pitch drifts", () => {
    const { feed } = listen()
    feed(LEARN_MS, HUM, 420)
    const drifting = (t: number) => 420 * 2 ** ((40 * Math.min(1, t / 60000)) / 1200)
    expect(always(feed(MEMORY_MS * 1.5, HUM, drifting))).toBe(true)
  })

  it("is hidden when it throbs, as two fans together do", () => {
    const { feed } = listen()
    const throb = (t: number) => HUM * (1 + 0.27 * Math.sin((2 * Math.PI * t) / 1000))
    feed(LEARN_MS * 3, throb)
    expect(always(feed(10000, throb))).toBe(true)
  })

  // The analyser hands over the last 170 ms, so a cut empties it bit by bit.
  const emptying = (t: number) => HUM * Math.sqrt(Math.max(0, 1 - t / 170) + 1e-4)
  const filling = (t: number) => HUM * Math.sqrt(Math.min(1, t / 170) + 1e-4)

  it("stays hidden through a dropout too short to notice", () => {
    const { feed } = listen()
    feed(LEARN_MS, HUM)
    feed(170, emptying)
    feed(170, filling)
    expect(always(feed(1000, HUM))).toBe(true)
  })

  // Regression: a moment without sound passed for a quiet room, so the hum that
  // came back was taken for a new tone. The filter in front of the analyser
  // rings on, so what it hands over is next to nothing but never quite zero.
  it.each([70, 300, 3000])("is learned again in the usual time after the microphone cuts out for %s ms", (gap) => {
    const { feed } = listen()
    feed(LEARN_MS, HUM)
    feed(170, emptying)
    feed(gap, (t) => HUM * 10 ** (-5 - t / 100), 0)
    feed(170, filling)
    expect(last(feed(LEARN_MS, HUM))).toBe(true)
  })

  it("is learned in the usual time while the microphone fades in", () => {
    const { feed } = listen()
    feed(700, (t) => (HUM * (t + 1)) / 700)
    expect(last(feed(LEARN_MS, HUM))).toBe(true)
  })

  it("does not come back when listening stops for a while", () => {
    const { feed, skip } = listen()
    feed(LEARN_MS, HUM)
    skip(20000)
    expect(always(feed(2000, HUM))).toBe(true)
  })

  it("does not count time spent not listening", () => {
    const { feed, skip } = listen()
    feed(BACKGROUND_AFTER_MS / 2, HUM)
    skip(BACKGROUND_AFTER_MS)
    expect(never(feed(BACKGROUND_AFTER_MS / 2, HUM))).toBe(true)
  })

  it("lets a new tone through once it stops", () => {
    const { feed } = listen()
    feed(LEARN_MS, HUM)
    feed(500, HUM / 10, 0)
    expect(never(feed(BACKGROUND_AFTER_MS, HUM))).toBe(true)
  })
})

describe("SteadyBackground: soft notes", () => {
  // Regression: a soft note held on a flute, a bow or a pitch pipe went blank
  // after eight seconds, though it was still sounding.
  it("shows one that started in a quiet room, however steady", () => {
    const { feed } = listen()
    feed(3000, QUIET_ROOM, 0)
    expect(never(feed(45000, HUM, 440))).toBe(true)
  })

  // Regression: a breath had to last a whole second to count as quiet, so after
  // a minute of long tones every one of them went blank eight seconds in.
  it("shows every long tone, with only short breaths between them", () => {
    const { feed } = listen()
    feed(3000, QUIET_ROOM, 0)
    for (let tone = 0; tone < 12; tone++) {
      expect(never(feed(12000, HUM, 440))).toBe(true)
      feed(385, QUIET_ROOM, 0)
    }
  })

  // Regression: only the level was compared, so a soft tune at an even level
  // went blank after eight seconds and stayed blank.
  it("shows a tune with no breaths at all, however even its level, and its last long note", () => {
    const { feed } = listen()
    const scale = [0, 2, 4, 5, 7, 9, 11, 12].map((semitone) => 262 * 2 ** (semitone / 12))
    for (let note = 0; note < 80; note++) {
      expect(never(feed(1000, HUM, scale[note % scale.length]))).toBe(true)
    }
    expect(never(feed(20000, HUM, 523))).toBe(true)
  })

  // Regression: multiples of the hum's pitch counted as hum.
  it.each([2, 3, 4, 0.5])("shows one at %s times the pitch of the hum before it", (ratio) => {
    const { feed } = listen()
    feed(LEARN_MS, HUM, 440)
    expect(never(feed(5000, HUM, 440 * ratio))).toBe(true)
  })

  // The closest notes come to mains hum: 35 cents in Europe, 49 in America.
  it.each([
    ["a bass G over 100 Hz hum", 100, 97.999],
    ["a low B over 60 Hz hum", 60, 61.735],
  ])("shows %s", (_, hum, note) => {
    const { feed } = listen()
    feed(LEARN_MS, HUM, hum)
    expect(never(feed(20000, HUM * 1.7, note))).toBe(true)
    expect(always(feed(1000, HUM, hum))).toBe(true)
  })

  // Regression: a soft note held over hum was learned as hum when it ended, and
  // never showed again.
  it.each([1.6, 2.2])("shows one held over hum, again and again, at %s times its level", (times) => {
    const { feed } = listen()
    feed(LEARN_MS, HUM)
    for (let hold = 0; hold < 3; hold++) {
      expect(never(feed(12000, HUM * times, 880))).toBe(true)
      feed(210, (t) => HUM * (times - ((times - 1) * t) / 210), 880)
      expect(always(feed(3000, HUM))).toBe(true)
    }
  })

  // Regression: a note held from the start was learned in place of the hum, and
  // the two stayed swapped.
  it("shows one again that was held before the hum was known, and hides the hum", () => {
    const { feed } = listen()
    feed(15000, HUM * 1.7, 880)
    feed(2000, HUM)
    for (let note = 0; note < 3; note++) {
      expect(never(feed(2500, HUM * 1.7, 880))).toBe(true)
      feed(2500, HUM)
    }
    expect(always(feed(1000, HUM))).toBe(true)
  })

  it("shows notes from a microphone that gates the silence between them", () => {
    const { feed } = listen()
    for (let note = 0; note < 20; note++) {
      expect(never(feed(3000, HUM, 440))).toBe(true)
      feed(1000, 0, 0)
    }
  })

  it("shows a fading string to the end", () => {
    const { feed } = listen()
    // 3 dB a second: a bass string's slow tail.
    expect(never(feed(12000, (t) => 0.005 * 10 ** ((-3 * t) / 20000), 41.2))).toBe(true)
  })

  it("shows a note at playing level for as long as it lasts", () => {
    const { feed } = listen()
    expect(never(feed(MEMORY_MS * 2, BACKGROUND_MAX_LEVEL * 1.1, 440))).toBe(true)
  })
})

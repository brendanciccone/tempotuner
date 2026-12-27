import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Metronome } from "@/components/metronome"
import TapTempo from "@/components/tap-tempo"
import { clickVoiceForAccent, SUBDIVISION_VOICE } from "@/utils/metronome-timing"
import { getSettings, setSetting } from "@/utils/settings"
import { pick } from "@/tests/helpers/pick"
import { mockWakeLock } from "@/tests/helpers/wake-lock"

// ----------------------------------------------------------------
// A Web Audio stand-in with a clock the test drives by hand. jsdom has no
// AudioContext, and the behaviour under test — how many contexts exist, when
// they are resumed, suspended and closed, and which voice each click gets — is
// all in the calls made against it.
// ----------------------------------------------------------------

class MockOscillator {
  type: OscillatorType = "sine"
  frequency = { value: 0 }
  onended: (() => void) | null = null
  connect = vi.fn()
  disconnect = vi.fn()
  start = vi.fn()
  stop = vi.fn()
}

class MockAudioContext {
  static instances: MockAudioContext[] = []
  static startState: AudioContextState = "suspended"
  static resumeError: DOMException | null = null

  state: AudioContextState = MockAudioContext.startState
  onstatechange: (() => void) | null = null
  currentTime = 0
  destination = {}
  oscillators: MockOscillator[] = []
  options: AudioContextOptions | undefined

  // State changes land asynchronously, as they do in Firefox and Safari: the
  // `state` attribute keeps its old value until the queued operation runs.
  resume = vi.fn(() => {
    if (MockAudioContext.resumeError) return Promise.reject(MockAudioContext.resumeError)
    return Promise.resolve().then(() => {
      this.state = "running"
    })
  })
  suspend = vi.fn(() =>
    Promise.resolve().then(() => {
      this.state = "suspended"
    }),
  )
  close = vi.fn(() => {
    this.state = "closed"
    return Promise.resolve()
  })

  constructor(options?: AudioContextOptions) {
    this.options = options
    MockAudioContext.instances.push(this)
  }

  createOscillator = () => {
    const osc = new MockOscillator()
    this.oscillators.push(osc)
    return osc
  }

  createGain = () => ({
    gain: { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  })
}

let audioSessionDesc: PropertyDescriptor | undefined

beforeEach(() => {
  vi.useFakeTimers()
  MockAudioContext.instances = []
  MockAudioContext.startState = "suspended"
  MockAudioContext.resumeError = null
  vi.stubGlobal("AudioContext", MockAudioContext)
  audioSessionDesc = Object.getOwnPropertyDescriptor(navigator, "audioSession")
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  if (audioSessionDesc) {
    Object.defineProperty(navigator, "audioSession", audioSessionDesc)
  } else {
    delete (navigator as { audioSession?: unknown }).audioSession
  }
})

const renderMetronome = (bpm = 120) => {
  const onBpmChange = vi.fn()
  const utils = render(<Metronome bpm={bpm} onBpmChange={onBpmChange} />)
  return { ...utils, onBpmChange }
}

const toggle = () => fireEvent.click(screen.getByRole("button", { name: /metronome/i }))

/** Move the audio clock forward and let the scheduler's timer chain run. */
const advanceClock = (context: MockAudioContext, seconds: number) => {
  act(() => {
    context.currentTime += seconds
    vi.advanceTimersByTime(seconds * 1000)
  })
}

const onlyContext = (): MockAudioContext => {
  expect(MockAudioContext.instances).toHaveLength(1)
  return MockAudioContext.instances[0]
}

// ----------------------------------------------------------------
// AudioContext lifecycle
// ----------------------------------------------------------------

describe("metronome audio lifecycle", () => {
  it("creates nothing until the metronome is started", () => {
    renderMetronome()
    expect(MockAudioContext.instances).toHaveLength(0)
  })

  it("reuses one AudioContext across stop and start", () => {
    // Regression: the first start created a context, closed it, and created a
    // second; every later start closed and recreated it again. Browsers cap
    // live contexts and close() is asynchronous, so rapid toggling stacked
    // them up.
    renderMetronome()

    toggle()
    toggle()
    toggle()
    toggle()
    toggle()

    const context = onlyContext()
    expect(context.close).not.toHaveBeenCalled()
  })

  it("resumes the context synchronously inside the click", () => {
    // Safari only lets audio start from within a user gesture, so resume()
    // must be called before the click handler returns, not after an await.
    renderMetronome()
    toggle()

    expect(onlyContext().resume).toHaveBeenCalledTimes(1)
  })

  it("resumes on every start, even when the context still reports running", async () => {
    // Regression: start skipped resume() whenever state read "running". In
    // Firefox and Safari a stop's suspend() leaves state at "running" until it
    // lands, so a quick stop-then-start skipped the resume, the suspend landed
    // afterwards, and the panel showed Running with no sound.
    MockAudioContext.startState = "running"
    renderMetronome()

    toggle()
    toggle()
    toggle()
    const context = onlyContext()
    await act(async () => {
      await Promise.resolve()
    })

    expect(context.resume).toHaveBeenCalledTimes(2)
    expect(context.state).toBe("running")
  })

  it("suspends the context on stop and resumes it on the next start", () => {
    renderMetronome()
    toggle()
    const context = onlyContext()

    toggle()
    expect(context.suspend).toHaveBeenCalledTimes(1)

    toggle()
    expect(context.resume).toHaveBeenCalledTimes(2)
  })

  it("closes the context on unmount", () => {
    const { unmount } = renderMetronome()
    toggle()
    const context = onlyContext()

    unmount()

    expect(context.close).toHaveBeenCalledTimes(1)
  })

  it("asks for a low-latency context", () => {
    renderMetronome()
    toggle()

    expect(onlyContext().options).toEqual({ latencyHint: "interactive" })
  })
})

// ----------------------------------------------------------------
// Failure paths
// ----------------------------------------------------------------

describe("metronome without Web Audio", () => {
  it("reports a fault instead of crashing when AudioContext is missing", () => {
    // Regression: start dereferenced the context with a non-null assertion, so
    // a browser without Web Audio threw from the click handler.
    vi.stubGlobal("AudioContext", undefined)
    vi.stubGlobal("webkitAudioContext", undefined)
    renderMetronome()

    toggle()

    expect(screen.getByRole("alert")).toHaveTextContent(/audio output is not available/i)
    expect(screen.getByRole("button", { name: /metronome/i })).toHaveAttribute("aria-pressed", "false")
  })

  it("reports a fault when the AudioContext constructor throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    class ThrowingAudioContext {
      constructor() {
        throw new DOMException("No output device", "NotSupportedError")
      }
    }
    vi.stubGlobal("AudioContext", ThrowingAudioContext)
    renderMetronome()

    toggle()

    expect(screen.getByRole("alert")).toHaveTextContent(/audio output is not available/i)
    expect(screen.getByRole("button", { name: /metronome/i })).toHaveAttribute("aria-pressed", "false")
  })

  it("stops and reports a fault when resume() is rejected", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    MockAudioContext.resumeError = new DOMException("blocked", "NotAllowedError")
    renderMetronome()

    await act(async () => {
      toggle()
    })

    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't start audio/i)
    expect(screen.getByRole("button", { name: /metronome/i })).toHaveAttribute("aria-pressed", "false")
  })
})

// ----------------------------------------------------------------
// Interruptions: on iOS a phone call or Siri parks the context
// ----------------------------------------------------------------

describe("metronome interruptions", () => {
  const interrupt = async (context: MockAudioContext) => {
    await act(async () => {
      context.state = "suspended"
      context.onstatechange?.()
      await vi.advanceTimersByTimeAsync(600)
    })
  }

  const startRunning = async () => {
    renderMetronome()
    await act(async () => {
      toggle()
    })
    return onlyContext()
  }

  it("resumes and keeps running when the browser allows it", async () => {
    const context = await startRunning()

    await interrupt(context)

    expect(context.state).toBe("running")
    expect(screen.getByRole("button", { name: /metronome/i })).toHaveAttribute("aria-pressed", "true")
  })

  it("stops and says so when the audio will not come back", async () => {
    const context = await startRunning()
    context.resume.mockImplementation(() => new Promise<void>(() => {}))

    await interrupt(context)

    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't start audio/i)
    expect(screen.getByRole("button", { name: /metronome/i })).toHaveAttribute("aria-pressed", "false")
  })

  it("does not let a recovery from before a restart stop the new run", async () => {
    const context = await startRunning()
    context.resume.mockImplementation(() => new Promise<void>(() => {}))
    await act(async () => {
      context.state = "suspended"
      context.onstatechange?.()
      await vi.advanceTimersByTimeAsync(300)
    })
    await act(async () => toggle())
    await act(async () => toggle())

    // The old recovery gives up here, 200 ms into the new run.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })

    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByRole("button", { name: /metronome/i })).toHaveAttribute("aria-pressed", "true")
  })

  it("ignores the suspend its own stop button causes", async () => {
    const context = await startRunning()
    await act(async () => {
      toggle()
    })
    context.resume.mockClear()

    await interrupt(context)

    expect(context.resume).not.toHaveBeenCalled()
    expect(screen.queryByRole("alert")).toBeNull()
  })
})

// ----------------------------------------------------------------
// Scheduling
// ----------------------------------------------------------------

describe("metronome scheduling", () => {
  it("schedules the first click 100ms after start, as the downbeat voice", () => {
    renderMetronome(120)
    toggle()
    const context = onlyContext()

    advanceClock(context, 0.05)

    expect(context.oscillators).toHaveLength(1)
    const [first] = context.oscillators
    expect(first.start).toHaveBeenCalledWith(0.1)
    expect(first.frequency.value).toBe(clickVoiceForAccent("primary").frequency)
  })

  it("spaces clicks by the tempo and accents only the downbeat in 4/4", () => {
    renderMetronome(120)
    toggle()
    const context = onlyContext()

    // 0.1, 0.6, 1.1, 1.6, 2.1 — five clicks inside 2.05s plus the 100ms lookahead.
    for (let i = 0; i < 41; i++) advanceClock(context, 0.05)

    const startTimes = context.oscillators.map((osc) => osc.start.mock.calls[0][0] as number)
    expect(startTimes.map((t) => Number(t.toFixed(3)))).toEqual([0.1, 0.6, 1.1, 1.6, 2.1])
    const frequencies = context.oscillators.map((osc) => osc.frequency.value)
    const primary = clickVoiceForAccent("primary").frequency
    const regular = clickVoiceForAccent("regular").frequency
    expect(frequencies).toEqual([primary, regular, regular, regular, primary])
  })

  it("picks up a tempo change while running", () => {
    const onBpmChange = vi.fn()
    const { rerender } = render(<Metronome bpm={120} onBpmChange={onBpmChange} />)
    toggle()
    const context = onlyContext()
    advanceClock(context, 0.05) // first click at 0.1

    rerender(<Metronome bpm={60} onBpmChange={onBpmChange} />)
    for (let i = 0; i < 30; i++) advanceClock(context, 0.05)

    const startTimes = context.oscillators.map((osc) => Number((osc.start.mock.calls[0][0] as number).toFixed(3)))
    // 0.1 then 0.6 (already committed at 120 BPM), then one second apart.
    expect(startTimes.slice(0, 3)).toEqual([0.1, 0.6, 1.6])
  })

  it("plays an out-of-range tap tempo at the nearest playable tempo", () => {
    renderMetronome(300)
    toggle()
    const context = onlyContext()

    for (let i = 0; i < 10; i++) advanceClock(context, 0.05)

    const [first, second] = context.oscillators.map((osc) => osc.start.mock.calls[0][0] as number)
    expect(second - first).toBeCloseTo(60 / 240, 6)
  })

  it("stops every scheduled click on stop", () => {
    renderMetronome(120)
    toggle()
    const context = onlyContext()
    advanceClock(context, 0.05)

    toggle()

    // Every click was given a scheduled stop when it was queued; stop has to
    // add an immediate one, or queued clicks still sound after a restart.
    context.oscillators.forEach((osc) => expect(osc.stop).toHaveBeenLastCalledWith())
    const before = context.oscillators.length
    advanceClock(context, 2)
    expect(context.oscillators).toHaveLength(before)
  })

  it("drops the beats missed while its timer was frozen", () => {
    // Regression: a locked phone stops timers while the audio clock can keep
    // running. On return every missed click was scheduled in the past, and Web
    // Audio starts those at once: a minute away was 120 clicks in one burst.
    renderMetronome(120)
    toggle()
    const context = onlyContext()
    advanceClock(context, 0.05) // first click at 0.1

    act(() => {
      context.currentTime = 61.8
      vi.advanceTimersByTime(20)
    })
    for (let i = 0; i < 10; i++) advanceClock(context, 0.05)

    const later = context.oscillators.slice(1)
    // Still on the grid the first click set: 0.1 + n * 0.5, 124 beats on. In
    // 4/4 that is a downbeat, though it is only the second click to sound.
    expect(later.map((osc) => Number((osc.start.mock.calls[0][0] as number).toFixed(3)))).toEqual([62.1])
    expect(later[0].frequency.value).toBe(clickVoiceForAccent("primary").frequency)

    // The lamps agree, and count on from there.
    const litBeats = () => screen.getAllByTestId("beat-cell").map((cell) => cell.dataset.lit === "true")
    expect(litBeats()).toEqual([true, false, false, false])
    for (let i = 0; i < 10; i++) advanceClock(context, 0.05)
    expect(litBeats()).toEqual([false, true, false, false])
  })

  it.each([
    [2, 0.25],
    [3, 1 / 6],
    [4, 0.125],
  ] as const)("splits each beat into %d clicks, quieter than the beats", (clicksPerBeat, spacing) => {
    setSetting("clicksPerBeat", clicksPerBeat)
    renderMetronome(120)
    toggle()
    const context = onlyContext()
    for (let i = 0; i < 40; i++) advanceClock(context, 0.05)

    const clicks = context.oscillators.map((osc) => ({ at: osc.start.mock.calls[0][0], hz: osc.frequency.value }))
    expect(clicks.length).toBeGreaterThanOrEqual(4 * clicksPerBeat)
    clicks.forEach(({ at, hz }, i) => {
      expect(at).toBeCloseTo(0.1 + i * spacing, 5)
      const beat = i / clicksPerBeat
      const voice = Number.isInteger(beat)
        ? clickVoiceForAccent(beat % 4 === 0 ? "primary" : "regular")
        : SUBDIVISION_VOICE
      expect(hz).toBe(voice.frequency)
    })
  })

  it("starts a new split on the next beat, never part way through one", () => {
    setSetting("clicksPerBeat", 4)
    renderMetronome(60)
    toggle()
    const context = onlyContext()
    // Past the second of the four clicks of beat one: 0.1, 0.35.
    for (let i = 0; i < 8; i++) advanceClock(context, 0.05)
    act(() => setSetting("clicksPerBeat", 1))
    for (let i = 0; i < 40; i++) advanceClock(context, 0.05)

    const times = context.oscillators.map((osc) => Number(osc.start.mock.calls[0][0].toFixed(3)))
    expect(times.slice(0, 6)).toEqual([0.1, 0.35, 0.6, 0.85, 1.1, 2.1])
  })

  it.each([
    ["part way through a beat", 1],
    ["on a beat", 4],
  ] as const)("takes up a new split chosen before a pause that began %s", (_name, clicksHeard) => {
    // Regression: the beats slept through were counted off in the old split,
    // so it went on sounding for the rest of the beat the pause ended in.
    setSetting("clicksPerBeat", 4)
    renderMetronome(60)
    toggle()
    const context = onlyContext()
    while (context.oscillators.length < clicksHeard) advanceClock(context, 0.025)
    act(() => setSetting("clicksPerBeat", 1))
    act(() => {
      context.currentTime = 1.55
      vi.advanceTimersByTime(20)
    })
    for (let i = 0; i < 40; i++) advanceClock(context, 0.05)

    const times = context.oscillators.map((osc) => Number(osc.start.mock.calls[0][0].toFixed(3)))
    expect(times.slice(clicksHeard, clicksHeard + 2)).toEqual([2.1, 3.1])
  })

  it("does not make a finer split wait out a whole beat more", () => {
    renderMetronome(60)
    toggle()
    const context = onlyContext()
    for (let i = 0; i < 6; i++) advanceClock(context, 0.05)
    act(() => setSetting("clicksPerBeat", 4))
    for (let i = 0; i < 40; i++) advanceClock(context, 0.05)

    const times = context.oscillators.map((osc) => Number(osc.start.mock.calls[0][0].toFixed(3)))
    expect(times.slice(0, 6)).toEqual([0.1, 1.1, 1.35, 1.6, 1.85, 2.1])
  })

  it("starts a new meter on its downbeat, once the split beat has played out", () => {
    setSetting("clicksPerBeat", 2)
    renderMetronome(60)
    toggle()
    const context = onlyContext()
    for (let i = 0; i < 4; i++) advanceClock(context, 0.05)
    pick("Time signature", "3/4")
    for (let i = 0; i < 80; i++) advanceClock(context, 0.05)

    const downbeats = context.oscillators
      .filter((osc) => osc.frequency.value === clickVoiceForAccent("primary").frequency)
      .map((osc) => Number(osc.start.mock.calls[0][0].toFixed(3)))
    expect(downbeats).toEqual([0.1, 1.1, 4.1])
    expect(getSettings().timeSignature).toBe("3/4")
  })

  it("queues further ahead while the tab is hidden", () => {
    // Hidden tabs can have their timers throttled to about once a second, so
    // a 100ms queue would run dry between scheduler passes.
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true)
    renderMetronome(120)
    toggle()
    const context = onlyContext()

    advanceClock(context, 0.02)

    // Every click due inside the next 1.5s is already committed.
    expect(context.oscillators.length).toBeGreaterThanOrEqual(3)
    hidden.mockRestore()
  })
})

describe("metronome screen lock", () => {
  it("keeps the screen on while it plays, and not after", async () => {
    const screenLock = mockWakeLock()
    renderMetronome()
    expect(screenLock.request).not.toHaveBeenCalled()
    await act(async () => toggle())
    expect(screenLock.held()).toBe(1)
    await act(async () => toggle())
    expect(screenLock.held()).toBe(0)
    screenLock.restore()
  })
})

// ----------------------------------------------------------------
// iOS audio session
// ----------------------------------------------------------------

describe("metronome audio session", () => {
  it("declares media playback while running and releases it on stop and unmount", () => {
    // Safari plays Web Audio in the "ambient" category, which the iPhone's
    // silent switch mutes; "playback" is how a page says it is media.
    const session = { type: "auto" }
    Object.defineProperty(navigator, "audioSession", { value: session, configurable: true })

    const { unmount } = renderMetronome()
    toggle()
    expect(session.type).toBe("playback")

    toggle()
    expect(session.type).toBe("auto")

    toggle()
    unmount()
    expect(session.type).toBe("auto")
  })

  it("does nothing in browsers without the Audio Session API", () => {
    delete (navigator as { audioSession?: unknown }).audioSession
    renderMetronome()

    expect(() => toggle()).not.toThrow()
  })
})

describe("metronome accessibility", () => {
  it("names the tempo slider on the element that has the slider role", () => {
    render(<Metronome bpm={120} onBpmChange={() => {}} />)

    expect(screen.getByRole("slider", { name: "Tempo in beats per minute" })).toBeInTheDocument()
  })

  it("lists the delay times from longest to shortest, each rounded once", () => {
    // The quarter note was rounded before it was multiplied, which put a whole
    // note at 126 BPM on 1904 ms, and two triplets sat below shorter notes.
    render(<Metronome bpm={126} onBpmChange={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: /calculator/i }))

    const times = screen.getAllByText(/^\d+ ms$/).map((cell) => parseInt(cell.textContent ?? "", 10))
    expect(times).toEqual([1905, 1429, 952, 714, 476, 357, 317, 238, 159, 119, 60])
  })

  it("gives the calculator a level 2 heading, one below the h1 in app.tsx", () => {
    render(<Metronome bpm={120} onBpmChange={() => {}} />)

    expect(screen.getByRole("heading", { level: 2, name: /calculator/i })).toBeInTheDocument()
  })
})

describe("clicks per beat", () => {
  const trigger = () => screen.getByRole("combobox", { name: "Clicks per beat" })

  it("says how many in words, and is remembered", () => {
    setSetting("clicksPerBeat", 3)
    renderMetronome()
    expect(trigger()).toHaveTextContent("3 clicks per beat")
    pick("Clicks per beat", "1 click per beat")
    expect(trigger()).toHaveTextContent("1 click per beat")
    expect(getSettings().clicksPerBeat).toBe(1)
  })

  it.each([
    ["4/4", [0, 1, 1, 2]],
    ["6/8", [1, 2, 2, 3]],
  ] as const)("draws the notes that fill one beat of %s", (signature, beams) => {
    // The beat of 6/8 is an eighth, so splitting it takes one beam more.
    setSetting("timeSignature", signature)
    for (const clicks of [1, 2, 3, 4] as const) {
      setSetting("clicksPerBeat", clicks)
      const { unmount } = renderMetronome()
      const drawing = trigger().querySelector("svg")!
      expect(drawing.querySelectorAll("ellipse")).toHaveLength(clicks)
      const flags = drawing.querySelectorAll("path").length
      expect(drawing.querySelectorAll("svg > rect").length + flags, `${clicks}`).toBe(beams[clicks - 1])
      expect(drawing.querySelector("text")?.textContent).toBe(clicks === 3 ? "3" : undefined)
      unmount()
    }
  })
})

// ----------------------------------------------------------------
// The tap pad beside it
// ----------------------------------------------------------------

describe("the tap pad while the metronome plays", () => {
  it("lights for a tap, never for a beat", () => {
    const { container } = render(<TapTempo />)
    const pad = screen.getByRole("button", { name: "Tap to set tempo" })
    toggle()
    const context = onlyContext()

    const beatsSeen = new Set<number>()
    const beats = Array.from(container.querySelectorAll(".step"))
    for (let i = 0; i < 100; i++) {
      advanceClock(context, 0.025)
      beatsSeen.add(beats.findIndex((beat) => beat.getAttribute("data-lit") === "true"))
      expect(pad).toHaveAttribute("data-lit", "false")
    }
    expect([...beatsSeen].filter((beat) => beat >= 0).sort()).toEqual([0, 1, 2, 3])

    fireEvent.keyDown(window, { key: "a", code: "KeyA" })
    expect(pad).toHaveAttribute("data-lit", "true")
    advanceClock(context, 0.1)
    expect(pad).toHaveAttribute("data-lit", "false")
  })
})

import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useReferenceTone } from "@/hooks/use-reference-tone"
import { INSTRUMENTS } from "@/utils/instruments"

class MockOscillator {
  frequency = { value: 0, setTargetAtTime: vi.fn() }
  onended: (() => void) | null = null
  setPeriodicWave = vi.fn()
  connect = vi.fn()
  start = vi.fn()
  stop = vi.fn()
}

class MockAudioContext {
  static instances: MockAudioContext[] = []
  static canRun = true
  state: string = "suspended"
  onstatechange: (() => void) | null = null
  currentTime = 0
  destination = {}
  oscillators: MockOscillator[] = []
  /** The gain each oscillator was last told to hold, before its fade. */
  levels = () => this.gains.map(({ setValueAtTime }) => setValueAtTime.mock.lastCall)
  private gains: { setValueAtTime: ReturnType<typeof vi.fn> }[] = []
  waves: number[] = []
  setState = (state: string) => {
    this.state = state
    this.onstatechange?.()
  }
  // Blocked audio leaves the promise pending, as browsers do.
  resume = vi.fn(async () => {
    if (!MockAudioContext.canRun) await new Promise(() => {})
    this.setState("running")
  })
  suspend = vi.fn(async () => this.setState("suspended"))
  close = vi.fn(async () => this.setState("closed"))
  createPeriodicWave = (_real: Float32Array, imag: Float32Array) => {
    this.waves.push(imag.length - 1)
    return {}
  }
  createOscillator = () => {
    const oscillator = new MockOscillator()
    this.oscillators.push(oscillator)
    return oscillator
  }
  createGain = () => {
    // 1 is what browsers report until something has been played through it.
    const gain = { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn() }
    this.gains.push(gain)
    return { gain, connect: vi.fn(), disconnect: vi.fn() }
  }
  constructor() {
    MockAudioContext.instances.push(this)
  }
}

const [LOW_E, A] = INSTRUMENTS.guitar.strings
const sounding = () =>
  MockAudioContext.instances.flatMap(({ oscillators }) => oscillators).filter(({ stop }) => !stop.mock.calls.length)

beforeEach(() => {
  vi.useFakeTimers()
  MockAudioContext.instances = []
  MockAudioContext.canRun = true
  vi.stubGlobal("AudioContext", MockAudioContext)
  Object.defineProperty(navigator, "audioSession", { value: { type: "auto" }, configurable: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete (navigator as { audioSession?: unknown }).audioSession
})

const press = async (run: () => void) => {
  await act(async () => {
    run()
    await vi.advanceTimersByTimeAsync(0)
  })
}

describe("useReferenceTone", () => {
  it("plays one string at a time, and stops on a second press", async () => {
    const { result } = renderHook(() => useReferenceTone(440))
    await press(() => result.current.toggleTone(LOW_E, true))
    expect(result.current.playingNote).toBe("E2")
    expect(sounding().map(({ frequency }) => frequency.value)).toEqual([expect.closeTo(82.407, 2)])

    await press(() => result.current.toggleTone(A, true))
    expect(result.current.playingNote).toBe("A2")
    expect(sounding().map(({ frequency }) => frequency.value)).toEqual([expect.closeTo(110, 2)])

    await press(() => result.current.toggleTone(A, true))
    expect(result.current.playingNote).toBeNull()
    expect(sounding()).toHaveLength(0)
    expect(MockAudioContext.instances).toHaveLength(1)
  })

  it("parks the audio device after a stop, but not under a tone started again at once", async () => {
    const { result } = renderHook(() => useReferenceTone(440))
    await press(() => result.current.toggleTone(A, true))
    await press(() => result.current.toggleTone(A, true))
    await press(() => result.current.toggleTone(A, true))
    await act(() => vi.advanceTimersByTimeAsync(1000))
    const [context] = MockAudioContext.instances
    expect(context.suspend).not.toHaveBeenCalled()
    expect(result.current.playingNote).toBe("A2")

    await press(() => result.current.toggleTone(A, true))
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(context.suspend).toHaveBeenCalledTimes(1)
    expect(result.current.toneError).toBeNull()
  })

  it("lets a tone go from the level it had reached, silent if the sound had yet to open", async () => {
    const { result } = renderHook(() => useReferenceTone(440))
    await press(() => result.current.toggleTone(LOW_E, true))
    const [context] = MockAudioContext.instances
    await press(() => result.current.toggleTone(A, true))
    expect(context.levels()[0]).toEqual([0, 0])

    context.currentTime = 0.01
    await press(() => result.current.toggleTone(LOW_E, true))
    expect(context.levels()[1]).toEqual([expect.closeTo(0.175, 5), 0.01])

    context.currentTime = 2
    await press(() => result.current.toggleTone(LOW_E, true))
    expect(context.levels()[2]).toEqual([0.35, 2])
  })

  it("waits for a sound output that opens slowly", async () => {
    MockAudioContext.canRun = false
    const { result } = renderHook(() => useReferenceTone(440))
    await press(() => result.current.toggleTone(A, true))
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(result.current).toMatchObject({ playingNote: "A2", toneError: null })

    const [context] = MockAudioContext.instances
    await act(async () => context.setState("running"))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(result.current).toMatchObject({ playingNote: "A2", toneError: null })
    expect(context.suspend).not.toHaveBeenCalled()
  })

  it("does not take its own parking for a phone call when the next press comes first", async () => {
    const { result } = renderHook(() => useReferenceTone(440))
    await press(() => result.current.toggleTone(A, true))
    const [context] = MockAudioContext.instances
    // As Firefox does it: both requests are answered together a moment later,
    // the park is reported twice, and the tone sounds once the output is open.
    const answered = () => new Promise<void>((resolve) => setTimeout(resolve, 10))
    context.suspend.mockImplementation(() => {
      setTimeout(() => context.setState("suspended"), 20)
      setTimeout(() => context.setState("suspended"), 21)
      return answered()
    })
    context.resume.mockImplementation(() => {
      setTimeout(() => context.setState("running"), 500)
      return answered()
    })
    await press(() => result.current.toggleTone(A, true))
    await act(() => vi.advanceTimersByTimeAsync(205))
    await press(() => result.current.toggleTone(LOW_E, true))
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(context.suspend).toHaveBeenCalledTimes(1)
    expect(result.current).toMatchObject({ playingNote: "E2", toneError: null })

    await act(async () => context.setState("interrupted"))
    expect(result.current.playingNote).toBeNull()
  })

  it("hears a phone call that comes just after its own parking", async () => {
    const { result } = renderHook(() => useReferenceTone(440))
    await press(() => result.current.toggleTone(A, true))
    await press(() => result.current.toggleTone(A, true))
    await act(() => vi.advanceTimersByTimeAsync(205))
    const [context] = MockAudioContext.instances
    expect(context.suspend).toHaveBeenCalledTimes(1)

    await press(() => result.current.toggleTone(LOW_E, true))
    expect(result.current.playingNote).toBe("E2")
    await act(async () => context.setState("interrupted"))
    expect(result.current.playingNote).toBeNull()
  })

  it("gives a low string the harmonics a phone speaker can play", async () => {
    const { result } = renderHook(() => useReferenceTone(440))
    await press(() => result.current.toggleTone(INSTRUMENTS.bass.strings[0], true))
    const [harmonics] = MockAudioContext.instances[0].waves
    expect(harmonics * 41.2).toBeGreaterThan(1000)
  })

  it("follows the A4 reference while it sounds", async () => {
    const { result, rerender } = renderHook(({ a4 }) => useReferenceTone(a4), { initialProps: { a4: 440 } })
    await press(() => result.current.toggleTone(A, true))
    rerender({ a4: 432 })
    expect(sounding()[0].frequency.setTargetAtTime).toHaveBeenLastCalledWith(expect.closeTo(108, 5), 0, 0.01)
  })

  it("asks for media playback only while the microphone is off, since it would end the capture", async () => {
    const { result } = renderHook(() => useReferenceTone(440))
    await press(() => result.current.toggleTone(A, true))
    expect(navigator.audioSession?.type).toBe("auto")
    await press(() => result.current.stopTone())

    await press(() => result.current.toggleTone(A, false))
    expect(navigator.audioSession?.type).toBe("playback")
    await press(() => result.current.stopTone())
    expect(navigator.audioSession?.type).toBe("auto")
  })

  it("lets the key up and says so when a phone call or the browser stops the sound", async () => {
    const { result } = renderHook(() => useReferenceTone(440))
    await press(() => result.current.toggleTone(A, true))
    await act(async () => MockAudioContext.instances[0].setState("interrupted"))
    expect(result.current.playingNote).toBeNull()
    expect(result.current.toneError).toMatch(/couldn't play/i)

    MockAudioContext.canRun = false
    await press(() => result.current.toggleTone(A, true))
    expect(result.current.toneError).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(result.current.playingNote).toBeNull()
    expect(result.current.toneError).toMatch(/couldn't play/i)
  })

  it("reports a browser with no audio output instead of crashing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.stubGlobal("AudioContext", undefined)
    const { result } = renderHook(() => useReferenceTone(440))
    await press(() => result.current.toggleTone(A, true))
    expect(result.current.playingNote).toBeNull()
    expect(result.current.toneError).toMatch(/couldn't play/i)
  })
})

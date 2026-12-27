import { describe, expect, it, vi, beforeEach, afterEach } from "vitest"

// ----------------------------------------------------------------
// Mock browser APIs that don't exist in jsdom
// ----------------------------------------------------------------

const mockGetUserMedia = vi.fn()
const mockAudioContextResume = vi.fn().mockResolvedValue(undefined)
const mockAudioContextClose = vi.fn().mockResolvedValue(undefined)
const mockCreateBiquadFilter = () => ({ type: "", frequency: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() })
const mockSourceConnect = vi.fn()
const mockSourceDisconnect = vi.fn()
const mockTrackStop = vi.fn()
const mockGetFloatTimeDomainData = vi.fn()

interface MockOptions {
  state?: string
}

const createMockAudioContext = (options: MockOptions = {}) => {
  return class MockAudioContext {
    state: string
    sampleRate = 44100
    resume = mockAudioContextResume
    close = mockAudioContextClose
    constructor() {
      this.state = options.state ?? "running"
    }
    createAnalyser = () => ({
      fftSize: 0,
      smoothingTimeConstant: 0,
      getFloatTimeDomainData: mockGetFloatTimeDomainData,
    })
    createBiquadFilter = mockCreateBiquadFilter
    createMediaStreamSource = () => ({
      connect: mockSourceConnect,
      disconnect: mockSourceDisconnect,
    })
  }
}

const mockStream = {
  getTracks: () => [{ stop: mockTrackStop }],
}

// Capture original descriptors so afterEach can fully restore globals.
// Without this, vi.stubGlobal + Object.defineProperty mutations would leak
// across tests (and potentially across test files when the suite is split).
let origIsSecureContextDesc: PropertyDescriptor | undefined
let origMediaDevicesDesc: PropertyDescriptor | undefined

beforeEach(() => {
  vi.clearAllMocks()

  vi.stubGlobal("AudioContext", createMockAudioContext())

  origIsSecureContextDesc = Object.getOwnPropertyDescriptor(window, "isSecureContext")
  Object.defineProperty(window, "isSecureContext", {
    value: true,
    writable: true,
    configurable: true,
  })

  // Replace navigator.mediaDevices with a fresh object (spreading any existing
  // properties). Mutating the existing object would leak the mock onto the
  // captured descriptor's value and defeat restoration in afterEach.
  origMediaDevicesDesc = Object.getOwnPropertyDescriptor(navigator, "mediaDevices")
  const originalMediaDevices = origMediaDevicesDesc?.value as MediaDevices | undefined
  Object.defineProperty(navigator, "mediaDevices", {
    value: { ...originalMediaDevices, getUserMedia: mockGetUserMedia },
    writable: true,
    configurable: true,
  })

  mockGetUserMedia.mockResolvedValue(mockStream)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()

  // Restore the original descriptor when one existed; otherwise delete the
  // property we injected so we don't leak test-added own properties between
  // tests (or, in theory, across files when the suite is split).
  if (origIsSecureContextDesc) {
    Object.defineProperty(window, "isSecureContext", origIsSecureContextDesc)
  } else {
    delete (window as { isSecureContext?: boolean }).isSecureContext
  }
  if (origMediaDevicesDesc) {
    Object.defineProperty(navigator, "mediaDevices", origMediaDevicesDesc)
  } else {
    delete (navigator as { mediaDevices?: MediaDevices }).mediaDevices
  }
})

// ----------------------------------------------------------------
// AudioAnalyzer unit tests
// ----------------------------------------------------------------

import { AudioAnalyzer } from "@/utils/audio-analyzer"

describe("AudioAnalyzer", () => {
  it("requests microphone permissions and returns 'success' on initialize()", async () => {
    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("success")
    expect(mockGetUserMedia).toHaveBeenCalledWith({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    })
    expect(onError).not.toHaveBeenCalled()

    await analyzer.cleanup()
  })

  it("returns 'error' and reports a permission-denied message on NotAllowedError", async () => {
    mockGetUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("error")
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/access denied/i))
  })

  it("reports a 'no microphone found' message on NotFoundError", async () => {
    mockGetUserMedia.mockRejectedValueOnce(new DOMException("No mic", "NotFoundError"))

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("error")
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/no microphone/i))
  })

  it("reports a 'mic in use' message on NotReadableError", async () => {
    mockGetUserMedia.mockRejectedValueOnce(new DOMException("Busy", "NotReadableError"))

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("error")
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/in use/i))
  })

  it("reports a 'constraints unsupported' message on OverconstrainedError", async () => {
    mockGetUserMedia.mockRejectedValueOnce(
      new DOMException("Bad constraints", "OverconstrainedError")
    )

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("error")
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/settings/i))
  })

  it("detects insecure context before requesting microphone", async () => {
    Object.defineProperty(window, "isSecureContext", {
      value: false,
      writable: true,
      configurable: true,
    })

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("error")
    expect(mockGetUserMedia).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/secure connection|HTTPS/i))
  })

  it("detects missing mediaDevices and reports unsupported browser", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: undefined,
      writable: true,
      configurable: true,
    })

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("error")
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/doesn't support/i))
  })

  it("handles missing AudioContext gracefully", async () => {
    vi.stubGlobal("AudioContext", undefined)
    vi.stubGlobal("webkitAudioContext", undefined)

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("error")
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/web audio is not available/i))
  })

  it("creates the AudioContext at the device's own sample rate", async () => {
    // Regression: the context was created with { sampleRate: 44100 }. Firefox
    // accepts that, then refuses to connect a mic stream to a context whose
    // rate differs from the device's — so on the common 48kHz mic the tuner
    // failed with "Couldn't start the tuner". The constructor here records its
    // options and the source node rejects a mismatched rate the way Firefox does.
    const constructorOptions: (AudioContextOptions | undefined)[] = []
    class DeviceRateAudioContext {
      state = "running"
      sampleRate: number
      resume = mockAudioContextResume
      close = mockAudioContextClose
      constructor(opts?: AudioContextOptions) {
        constructorOptions.push(opts)
        this.sampleRate = opts?.sampleRate ?? 48000
      }
      createAnalyser = () => ({
        fftSize: 0,
        smoothingTimeConstant: 0,
        getFloatTimeDomainData: mockGetFloatTimeDomainData,
      })
      createBiquadFilter = mockCreateBiquadFilter
      createMediaStreamSource = () => {
        if (this.sampleRate !== 48000) {
          throw new DOMException(
            "Connecting AudioNodes from AudioContexts with different sample-rate is currently not supported.",
            "NotSupportedError",
          )
        }
        return { connect: mockSourceConnect, disconnect: mockSourceDisconnect }
      }
    }
    vi.stubGlobal("AudioContext", DeviceRateAudioContext)

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("success")
    expect(constructorOptions).toHaveLength(1)
    expect(constructorOptions[0]?.sampleRate).toBeUndefined()
    expect(analyzer.getSampleRate()).toBe(48000)
    expect(onError).not.toHaveBeenCalled()

    await analyzer.cleanup()
  })

  it("sizes the analysis frame from the device rate", async () => {
    // At 192kHz an 8192-sample frame cannot hold a bass E1 period; the
    // analyser has to be given a frame sized for the rate the context got.
    class HighRateAudioContext {
      state = "running"
      sampleRate = 192000
      resume = mockAudioContextResume
      close = mockAudioContextClose
      createAnalyser = () => ({
        fftSize: 0,
        smoothingTimeConstant: 0,
        getFloatTimeDomainData: mockGetFloatTimeDomainData,
      })
      createBiquadFilter = mockCreateBiquadFilter
      createMediaStreamSource = () => ({ connect: mockSourceConnect, disconnect: mockSourceDisconnect })
    }
    vi.stubGlobal("AudioContext", HighRateAudioContext)

    const analyzer = new AudioAnalyzer(vi.fn())
    expect(await analyzer.initialize()).toBe("success")

    expect(analyzer.getAudioData()?.length).toBe(16384)
    await analyzer.cleanup()
  })

  it("reports Web Audio as unavailable when the AudioContext constructor throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    class ThrowingAudioContext {
      constructor() {
        throw new DOMException("No audio device", "NotSupportedError")
      }
    }
    vi.stubGlobal("AudioContext", ThrowingAudioContext)

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("error")
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/web audio is not available/i))
    expect(mockGetUserMedia).not.toHaveBeenCalled()
  })

  it("releases a microphone granted after cleanup() and reports 'cancelled'", async () => {
    // Regression: switching tabs while the permission prompt was open ran
    // cleanup() before getUserMedia resolved. The late grant was then stored on
    // a torn-down analyzer and never stopped, so the mic and the browser's
    // recording indicator stayed on until the page was reloaded.
    let grant: (stream: typeof mockStream) => void = () => {
      throw new Error("getUserMedia was not called")
    }
    mockGetUserMedia.mockImplementation(
      () => new Promise<typeof mockStream>((resolve) => (grant = resolve)),
    )

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)
    const pending = analyzer.initialize()
    await vi.waitFor(() => expect(mockGetUserMedia).toHaveBeenCalled())

    await analyzer.cleanup()
    grant(mockStream)

    expect(await pending).toBe("cancelled")
    expect(mockTrackStop).toHaveBeenCalledTimes(1)
    expect(mockSourceConnect).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it("reports a microphone refusal that arrives after cleanup() as 'cancelled', not an error", async () => {
    // The prompt can be answered after the tuner is gone — or, under React
    // StrictMode's remount, after a second analyzer has already started. A
    // stale refusal reported through onError would land on that new mount.
    let refuse: (err: DOMException) => void = () => {
      throw new Error("getUserMedia was not called")
    }
    mockGetUserMedia.mockImplementation(
      () => new Promise<typeof mockStream>((_, reject) => (refuse = reject)),
    )

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)
    const pending = analyzer.initialize()
    await vi.waitFor(() => expect(mockGetUserMedia).toHaveBeenCalled())

    await analyzer.cleanup()
    refuse(new DOMException("Permission denied", "NotAllowedError"))

    expect(await pending).toBe("cancelled")
    expect(onError).not.toHaveBeenCalled()
  })

  it("asks for the microphone even though resume() never settles", async () => {
    // Regression: without a user gesture Chrome, Firefox and Safari leave
    // resume() pending instead of rejecting it. initialize() awaited it first,
    // so a first visit never requested the microphone and the panel sat on
    // "Requesting microphone access" for good.
    mockAudioContextResume.mockImplementation(() => new Promise<void>(() => {}))
    vi.stubGlobal("AudioContext", createMockAudioContext({ state: "suspended" }))

    const analyzer = new AudioAnalyzer(vi.fn())

    expect(await analyzer.initialize()).toBe("needs-gesture")
    expect(mockGetUserMedia).toHaveBeenCalledTimes(1)

    await analyzer.cleanup()
    mockAudioContextResume.mockReset().mockResolvedValue(undefined)
  })

  it("returns 'cancelled' when cleanup() runs while the context is still resuming", async () => {
    let finishResume: () => void = () => {
      throw new Error("resume was not called")
    }
    mockAudioContextResume
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => new Promise<void>((resolve) => (finishResume = resolve)))
    vi.stubGlobal("AudioContext", createMockAudioContext({ state: "suspended" }))

    const analyzer = new AudioAnalyzer(vi.fn())
    const pending = analyzer.initialize()
    await vi.waitFor(() => expect(mockAudioContextResume).toHaveBeenCalledTimes(2))

    await analyzer.cleanup()
    finishResume()

    expect(await pending).toBe("cancelled")
    expect(mockTrackStop).toHaveBeenCalledTimes(1)
  })

  it("returns 'needs-gesture' when the AudioContext stays suspended after resume()", async () => {
    // Simulate iOS Safari: resume() resolves but state remains "suspended"
    vi.stubGlobal("AudioContext", createMockAudioContext({ state: "suspended" }))

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("needs-gesture")
    expect(mockAudioContextResume).toHaveBeenCalled()
    expect(analyzer.isSuspended()).toBe(true)

    await analyzer.cleanup()
  })

  it("resumes a suspended AudioContext during initialize()", async () => {
    vi.stubGlobal("AudioContext", createMockAudioContext({ state: "suspended" }))

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    await analyzer.initialize()

    expect(mockAudioContextResume).toHaveBeenCalled()

    await analyzer.cleanup()
  })

  it("cleanup() releases all resources", async () => {
    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    await analyzer.initialize()
    await analyzer.cleanup()

    expect(mockTrackStop).toHaveBeenCalled()
    expect(mockAudioContextClose).toHaveBeenCalled()
    expect(analyzer.getAudioData()).toBeNull()
  })

  it("does not request microphone again if stream already exists", async () => {
    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    await analyzer.initialize()
    expect(mockGetUserMedia).toHaveBeenCalledTimes(1)

    await analyzer.initialize()
    expect(mockGetUserMedia).toHaveBeenCalledTimes(1)

    await analyzer.cleanup()
  })

  it("resume() does nothing if AudioContext is already running", async () => {
    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)
    await analyzer.initialize()

    const running = await analyzer.resume()
    expect(running).toBe(true)
    expect(mockAudioContextResume).toHaveBeenCalledTimes(0)

    await analyzer.cleanup()
  })

  it("resume() returns true when context transitions from suspended to running", async () => {
    // Custom mock where resume() flips state to "running"
    const dynamicContext = (() => {
      let currentState = "suspended"
      return class {
        get state() {
          return currentState
        }
        sampleRate = 44100
        resume = vi.fn().mockImplementation(async () => {
          currentState = "running"
        })
        close = mockAudioContextClose
        createAnalyser = () => ({
          fftSize: 0,
          smoothingTimeConstant: 0,
          getFloatTimeDomainData: mockGetFloatTimeDomainData,
        })
        createBiquadFilter = mockCreateBiquadFilter
        createMediaStreamSource = () => ({
          connect: mockSourceConnect,
          disconnect: mockSourceDisconnect,
        })
      }
    })()
    vi.stubGlobal("AudioContext", dynamicContext)

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)
    const initResult = await analyzer.initialize()

    expect(initResult).toBe("success")
    expect(analyzer.isSuspended()).toBe(false)

    await analyzer.cleanup()
  })

  it("listens through a filter that takes out the rumble below the lowest note", async () => {
    const filter = { type: "", frequency: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() }
    const analyser = { fftSize: 0, smoothingTimeConstant: 0, getFloatTimeDomainData: mockGetFloatTimeDomainData }
    const BaseContext = createMockAudioContext()
    vi.stubGlobal(
      "AudioContext",
      class extends BaseContext {
        createBiquadFilter = () => filter
        createAnalyser = () => analyser
      },
    )
    const analyzer = new AudioAnalyzer(vi.fn())
    await analyzer.initialize()

    expect(filter.type).toBe("highpass")
    expect(filter.frequency.value).toBeGreaterThan(15)
    expect(filter.frequency.value).toBeLessThan(27)
    expect(mockSourceConnect).toHaveBeenCalledExactlyOnceWith(filter)
    expect(filter.connect).toHaveBeenCalledExactlyOnceWith(analyser)

    await analyzer.cleanup()
  })

  it("falls back to webkitAudioContext when window.AudioContext is missing", async () => {
    vi.stubGlobal("AudioContext", undefined)
    vi.stubGlobal("webkitAudioContext", createMockAudioContext())

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const result = await analyzer.initialize()

    expect(result).toBe("success")
    expect(onError).not.toHaveBeenCalled()

    await analyzer.cleanup()
  })

  it("can be re-initialized after cleanup() (the underlying retry mechanism)", async () => {
    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    // First attempt: deny permission
    mockGetUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))
    const first = await analyzer.initialize()
    expect(first).toBe("error")
    expect(onError).toHaveBeenCalledTimes(1)

    // User changes browser permission, app calls retry → cleanup() + initialize()
    await analyzer.cleanup()
    onError.mockClear()

    // Second attempt: succeeds
    mockGetUserMedia.mockResolvedValueOnce(mockStream)
    const second = await analyzer.initialize()

    expect(second).toBe("success")
    expect(mockGetUserMedia).toHaveBeenCalledTimes(2)
    expect(onError).not.toHaveBeenCalled()

    await analyzer.cleanup()
  })

  it("resume() returns false when cleanup() runs during its wait", async () => {
    vi.stubGlobal("AudioContext", createMockAudioContext({ state: "suspended" }))
    const analyzer = new AudioAnalyzer(vi.fn())
    await analyzer.initialize()

    mockAudioContextResume.mockImplementationOnce(() => new Promise<void>(() => {}))
    const pending = analyzer.resume()
    await analyzer.cleanup()

    await expect(pending).resolves.toBe(false)
  })

  it("resume() returns false when called before initialize()", async () => {
    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)

    const running = await analyzer.resume()
    expect(running).toBe(false)
    expect(analyzer.isSuspended()).toBe(false)
  })

  it("cleanup() does not resolve until AudioContext.close() resolves", async () => {
    // Regression guard: the Web Audio spec only releases creation-blocking
    // resources after close()'s Promise resolves. If a future refactor drops
    // the `await` inside cleanup(), the retry flow could race a new
    // AudioContext creation against the pending close. Mock close() with a
    // deferred promise so we can observe that cleanup() actually waits.
    let resolveClose: (() => void) | undefined
    const deferredClose = vi.fn().mockImplementation(
      () => new Promise<void>((resolve) => {
        resolveClose = resolve
      })
    )

    class DeferredCloseContext {
      state = "running"
      sampleRate = 44100
      resume = mockAudioContextResume
      close = deferredClose
      createAnalyser = () => ({
        fftSize: 0,
        smoothingTimeConstant: 0,
        getFloatTimeDomainData: mockGetFloatTimeDomainData,
      })
      createBiquadFilter = mockCreateBiquadFilter
      createMediaStreamSource = () => ({
        connect: mockSourceConnect,
        disconnect: mockSourceDisconnect,
      })
    }
    vi.stubGlobal("AudioContext", DeferredCloseContext)

    const analyzer = new AudioAnalyzer(vi.fn())
    await analyzer.initialize()

    let cleanupDone = false
    const cleanupPromise = analyzer.cleanup().then(() => {
      cleanupDone = true
    })

    // Flush microtasks so any non-awaiting cleanup would have settled by now.
    await Promise.resolve()
    await Promise.resolve()
    expect(cleanupDone).toBe(false)
    expect(deferredClose).toHaveBeenCalled()

    // Release close() and confirm cleanup() now settles.
    resolveClose?.()
    await cleanupPromise
    expect(cleanupDone).toBe(true)
  })

  it("isSuspended() reflects the current AudioContext state", async () => {
    vi.stubGlobal("AudioContext", createMockAudioContext({ state: "suspended" }))

    const onError = vi.fn()
    const analyzer = new AudioAnalyzer(onError)
    await analyzer.initialize()

    expect(analyzer.isSuspended()).toBe(true)

    await analyzer.cleanup()
  })

})

// ----------------------------------------------------------------
// NoteDetector unit tests
// ----------------------------------------------------------------

import { NoteDetector } from "@/utils/note-detector"
import { DEFAULT_A4_FREQ } from "@/utils/note-utils"

describe("NoteDetector", () => {
  it("does not take a sliding pitch, such as speech, for a first note", () => {
    const detector = new NoteDetector()
    // A fifth over ten readings: 70 cents a step.
    for (let i = 0; i < 10; i++) {
      expect(detector.detectNote(150 * 2 ** ((i * 70) / 1200), 440, false)).toBeNull()
    }
  })

  it("keeps to one string for a note halfway between two, as its pitch settles", () => {
    const detector = new NoteDetector()
    // A3 on a guitar: a plucked string starts sharp and settles flat.
    const shown = Array.from({ length: 60 }, (_, i) => 3 - 4.5 * (i / 59)).map(
      (cents) => detector.detectNote(220 * 2 ** (cents / 1200), 440, false, "guitar")?.note,
    )
    expect(new Set(shown.filter(Boolean)).size).toBe(1)
  })

  it("shows a first note after four steady readings", () => {
    const detector = new NoteDetector()
    const readings = [110, 110.4, 109.8, 110.1].map((hz) => detector.detectNote(hz, 440, false)?.note ?? null)
    expect(readings).toEqual([null, null, null, "A2"])
  })

  it("returns null for invalid frequency", () => {
    const detector = new NoteDetector()
    expect(detector.detectNote(0, DEFAULT_A4_FREQ, false)).toBeNull()
    expect(detector.detectNote(-1, DEFAULT_A4_FREQ, false)).toBeNull()
  })

  it("detects A4 at 440Hz after enough consistent readings", () => {
    const detector = new NoteDetector()
    let result = null

    for (let i = 0; i < 15; i++) {
      result = detector.detectNote(440, DEFAULT_A4_FREQ, false)
    }

    expect(result).not.toBeNull()
    expect(result!.noteName).toBe("A")
    expect(result!.octave).toBe(4)
    expect(result!.tuningStatus).toBe("in-tune")
  })

  it("uses flat notation when useFlats is true", () => {
    const detector = new NoteDetector()
    let result = null

    for (let i = 0; i < 15; i++) {
      result = detector.detectNote(466.16, DEFAULT_A4_FREQ, true)
    }

    expect(result).not.toBeNull()
    expect(result!.noteName).toBe("Bb")
  })

  it("uses sharp notation when useFlats is false", () => {
    const detector = new NoteDetector()
    let result = null

    for (let i = 0; i < 15; i++) {
      result = detector.detectNote(466.16, DEFAULT_A4_FREQ, false)
    }

    expect(result).not.toBeNull()
    expect(result!.noteName).toBe("A#")
  })

  describe("over time", () => {
    const FRAME_MS = 35
    beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }))
    afterEach(() => vi.useRealTimers())

    /** Plays readings into a detector, one a frame, and lists what the panel says after each. */
    const play = (detector: NoteDetector, frequencies: number[], level: (i: number) => number = () => 0.05) =>
      frequencies.map((frequency, i) => {
        vi.advanceTimersByTime(FRAME_MS)
        detector.hear(level(i))
        return detector.detectNote(frequency, 440, false)
      })
    const steady = (frequency: number, seconds: number) => Array<number>(Math.round((seconds * 1000) / FRAME_MS)).fill(frequency)
    const cents = (offsets: number[]) => offsets.map((offset) => 440 * 2 ** (offset / 1200))
    const fading = (i: number) => 0.05 * 0.97 ** i

    // Regression: an octave from the note on the panel was always put down to a
    // slip of the detector, so low E and then its 12th fret read E2 twice.
    it.each([
      ["up", 82.41, 164.81, "E3"],
      ["down", 146.83, 73.42, "D2"],
    ])("follows a string plucked an octave %s", (_, first, second, note) => {
      const detector = new NoteDetector()
      play(detector, steady(first, 1.5), fading)
      const shown = play(detector, steady(second, 1), fading)
      expect(shown[Math.round(400 / FRAME_MS)]?.note).toBe(note)
      expect(shown.at(-1)?.note).toBe(note)
    })

    it("keeps a fading note in its octave when the detector slips", () => {
      const detector = new NoteDetector()
      const slips = Array.from({ length: 80 }, (_, i) => (i > 30 && i % 20 < 12 ? 440 : 220))
      const shown = play(detector, slips, fading).map((result) => result?.note)
      expect(new Set(shown.filter(Boolean))).toEqual(new Set(["A3"]))
    })

    // Regression: an acoustic guitar's low E loses its first harmonic seconds
    // before its second. The panel went from "E2 in tune" to E3, or with the
    // guitar's strings chosen to a D3 far too sharp, on a string left to ring.
    it("keeps a dying string in its octave once only its second harmonic is left", () => {
      const detector = new NoteDetector()
      play(detector, steady(82.41, 4), fading)
      const shown = play(detector, steady(164.81, 4), (i) => 0.0015 * 0.985 ** i)
      expect(new Set(shown.map((result) => result?.note))).toEqual(new Set(["E2"]))
    })

    // Regression: the player leaning in, or a phone that evens out the level, looked like a new note.
    it("keeps a dying string in its octave when its level swells a little", () => {
      const detector = new NoteDetector()
      play(detector, steady(82.41, 3), fading)
      const shown = play(detector, steady(164.81, 4), (i) => 0.004 * 10 ** (Math.sin(i / 10) / 20))
      expect(new Set(shown.map((result) => result?.note))).toEqual(new Set(["E2"]))
    })

    // Regression: the sound coming back looked like a pluck, and the panel then said E3 to the end.
    it.each([
      ["silence", 0],
      ["the noise of the room", 0.0005],
    ])("keeps a dying string in its octave when the sound drops out to %s", (_, quiet) => {
      const detector = new NoteDetector()
      play(detector, steady(82.41, 3), fading)
      const level = (i: number) => 0.004 * 0.985 ** i
      play(detector, steady(164.81, 1), level)
      play(detector, Array<number>(14).fill(0), () => quiet)
      const shown = play(detector, steady(164.81, 2), (i) => level(i + 43))
      expect(new Set(shown.map((result) => result?.note))).toEqual(new Set(["E2"]))
    })

    it("follows a soft pluck an octave up over a string that is dying away", () => {
      const detector = new NoteDetector()
      play(detector, steady(82.41, 3), fading)
      play(detector, steady(164.81, 1), (i) => 0.004 * 0.985 ** i)
      const shown = play(detector, steady(164.81, 0.6), (i) => 0.01 * 0.985 ** i)
      expect(shown[shown.length - 1]?.note).toBe("E3")
    })

    it.each([
      ["one of 0.9 seconds", [26]],
      ["two short ones further apart", [6, 12]],
    ])("puts slips at a steady level right: %s", (_, lengths) => {
      const detector = new NoteDetector()
      const readings = lengths.flatMap((length) => [...steady(82.41, 1.5), ...Array<number>(length).fill(164.81)])
      const shown = play(detector, readings).map((result) => result?.note)
      expect(new Set(shown.filter(Boolean))).toEqual(new Set(["E2"]))
    })

    it("does not take a stray reading for a break in a dying string's pitch", () => {
      const detector = new NoteDetector()
      play(detector, steady(61.74, 3), fading)
      const shown = play(detector, [...steady(123.47, 1), 246.94, 246.94, ...steady(123.47, 3)], (i) => 0.004 * 0.985 ** i)
      expect(new Set(shown.map((result) => result?.note))).toEqual(new Set(["B1"]))
    })

    it("does not let one stray reading move the needle", () => {
      const detector = new NoteDetector()
      const shown = play(detector, [...steady(82.41, 1), 123.5, ...steady(82.41, 0.5)]).filter((result) => result !== null)
      expect(new Set(shown.map((result) => result.cents))).toEqual(new Set([0]))
    })

    it.each([
      ["a wavering level", (i: number) => (i % 2 ? 0.08 : 0.05)],
      ["a knock before the slip", (i: number) => (i === 32 ? 0.2 : 0.05)],
      ["a slow swell", (i: number) => 0.01 * 1.03 ** i],
    ])("does not take %s for a pluck", (_, level) => {
      const detector = new NoteDetector()
      const slip = Array.from({ length: 80 }, (_, i) => (i >= 40 && i < 60 ? 164.81 : 82.41))
      const shown = play(detector, slip, level).map((result) => result?.note)
      expect(new Set(shown.filter(Boolean))).toEqual(new Set(["E2"]))
    })

    it("keeps a fading note in its octave when it was plucked in a quiet room", () => {
      const detector = new NoteDetector()
      for (let i = 0; i < 30; i++) {
        vi.advanceTimersByTime(FRAME_MS)
        detector.hear(0.0006)
        detector.reset()
      }
      const slips = Array.from({ length: 80 }, (_, i) => (i > 30 && i % 20 < 12 ? 440 : 220))
      const shown = play(detector, slips, fading).map((result) => result?.note)
      expect(new Set(shown.filter(Boolean))).toEqual(new Set(["A3"]))
    })

    // The hook resets the detector on every frame with nothing to show, so the
    // room's level has to outlive that for the first pluck to count as one.
    it("puts right a first note whose start read an octave low", () => {
      const detector = new NoteDetector()
      for (let i = 0; i < 30; i++) {
        vi.advanceTimersByTime(FRAME_MS)
        detector.hear(0.0006)
        detector.reset()
      }
      play(detector, steady(196, 0.16), fading)
      const shown = play(detector, steady(392, 0.4), (i) => fading(i + 5))
      expect(shown[shown.length - 1]?.note).toBe("G4")
    })

    it("follows an octave plucked only twice as loud as what still rings", () => {
      const detector = new NoteDetector()
      play(detector, steady(82.41, 1.5), () => 0.02)
      const shown = play(detector, steady(164.81, 0.6), (i) => 0.04 * 0.98 ** i)
      expect(shown[shown.length - 1]?.note).toBe("E3")
    })

    it("follows a slide up an octave, which has no attack, within a second", () => {
      const detector = new NoteDetector()
      play(detector, steady(220, 1.5))
      const shown = play(detector, steady(440, 1.2))
      expect(shown[Math.round(500 / FRAME_MS)]?.note).toBe("A3")
      expect(shown.at(-1)?.note).toBe("A4")
    })

    it("follows a slide down an octave on a fading string", () => {
      const detector = new NoteDetector()
      const shown = play(detector, [...steady(440, 1.5), ...steady(220, 1.4)], fading)
      expect(shown[shown.length - 1]?.note).toBe("A3")
    })

    it("goes by how loud this note was, not the one before it, to call it dying away", () => {
      const detector = new NoteDetector()
      play(detector, steady(220, 1), () => 0.2)
      play(detector, steady(0, 0.5), () => 0.0005)
      play(detector, steady(220, 1.5))
      const shown = play(detector, steady(440, 1.2))
      expect(shown[shown.length - 1]?.note).toBe("A4")
    })

    // Regression: on a string that fades, a slide looked like the string dying away.
    it.each([
      ["with the pitch lost on the way", () => 0],
      ["with the notes in between read", (i: number) => 220 * 2 ** ((i + 1) / 6)],
    ])("follows a slide up an octave on a fading string, %s", (_, between) => {
      const detector = new NoteDetector()
      const slide = [...steady(220, 1.5), ...Array.from({ length: 5 }, (_, i) => between(i)), ...steady(440, 1.4)]
      const shown = play(detector, slide, fading)
      expect(shown[shown.length - 1]?.note).toBe("A4")
    })

    it("calls a note in tune within 3 cents, and keeps it there until it is more than 5 out", () => {
      const detector = new NoteDetector()
      const statusAt = (offset: number) => play(detector, steady(cents([offset])[0], 1.5)).at(-1)?.tuningStatus
      expect(statusAt(5)).toBe("sharp")
      expect(statusAt(2.5)).toBe("in-tune")
      // Shown as 5: the panel follows once the pitch is past it.
      expect(statusAt(5.3)).toBe("in-tune")
      expect(statusAt(-5.3)).toBe("in-tune")
      expect(statusAt(-7)).toBe("flat")
      expect(statusAt(-4.8)).toBe("flat")
    })

    it("goes by the number on the panel, so the lamp holds as still as that does", () => {
      const detector = new NoteDetector()
      play(detector, steady(440, 1))
      const wavering = cents(Array.from({ length: 200 }, (_, i) => 5.3 + 0.5 * Math.sin(i / 8)))
      const shown = play(detector, wavering).slice(40)
      expect(new Set(shown.map((result) => result?.tuningStatus)).size).toBe(1)
    })

    it("holds the next note to 3 cents too, however the last one stood", () => {
      const detector = new NoteDetector()
      play(detector, steady(440, 1))
      const next = play(detector, steady(493.88 * 2 ** (4.5 / 1200), 1)).at(-1)
      expect(next).toMatchObject({ note: "B4", tuningStatus: "sharp" })
    })

    it("shows the next note's own frequency when both are in tune", () => {
      const detector = new NoteDetector()
      play(detector, steady(440, 1))
      const shown = play(detector, steady(493.88, 1))
      expect(shown[shown.length - 1]).toMatchObject({ note: "B4", smoothedFrequency: 493.9 })
    })

    // Regression: the Hz were worked out from cents still smoothed against the old reference.
    it("moves the cents and not the frequency when the A4 reference changes", () => {
      const detector = new NoteDetector()
      play(detector, steady(440, 1))
      for (const reference of [441, 442, 443]) {
        vi.advanceTimersByTime(FRAME_MS)
        const result = detector.detectNote(440, reference, false)
        expect(result).toMatchObject({ smoothedFrequency: 440, cents: Math.round(1200 * Math.log2(440 / reference)) })
      }
    })

    it("keeps a note in tune when it only changes its name to a flat", () => {
      const detector = new NoteDetector()
      const at = (offset: number) => 466.16 * 2 ** (offset / 1200)
      play(detector, steady(at(0), 1))
      expect(play(detector, steady(at(4.4), 1)).pop()).toMatchObject({ note: "A#4", tuningStatus: "in-tune" })
      vi.advanceTimersByTime(FRAME_MS)
      expect(detector.detectNote(at(4.4), 440, true)).toMatchObject({ note: "Bb4", tuningStatus: "in-tune" })
    })

    it("holds the panel still while a string wavers between two numbers", () => {
      const detector = new NoteDetector()
      const wavering = cents(Array.from({ length: 200 }, (_, i) => 1.5 + 0.45 * Math.sin(i / 6)))
      const shown = play(detector, wavering).filter((result) => result !== null)
      const readouts = new Set(shown.slice(20).map((result) => `${result.cents} ${result.smoothedFrequency}`))
      expect(readouts.size).toBe(1)
    })

    it("follows a string being tuned, with the cents and the frequency in step", () => {
      const detector = new NoteDetector()
      const turning = cents(Array.from({ length: 120 }, (_, i) => -30 + i / 4))
      const shown = play(detector, turning).filter((result) => result !== null)
      for (const { cents: shownCents, smoothedFrequency } of shown) {
        expect(Math.abs(centsFromFrequencies(smoothedFrequency, 440) - shownCents)).toBeLessThan(1.1)
      }
      expect(Math.abs(shown.at(-1)?.cents ?? NaN)).toBeLessThanOrEqual(3)
    })
  })

  it("reset() clears all state", () => {
    const detector = new NoteDetector()

    for (let i = 0; i < 15; i++) {
      detector.detectNote(440, DEFAULT_A4_FREQ, false)
    }

    detector.reset()

    expect(detector.detectNote(440, DEFAULT_A4_FREQ, false)).toBeNull()
    expect(detector.getBufferFillRatio()).toBeLessThan(1)
  })
})

// ----------------------------------------------------------------
// Audio processing utility tests
// ----------------------------------------------------------------

import {
  getRMS,
  getMedianFrequency,
  isFrequencyConsistent,
  centsFromFrequencies,
  correctOctaveError,
} from "@/utils/audio-processing"

describe("getRMS", () => {
  it("returns 0 for silent buffer", () => {
    const buffer = new Float32Array(1024)
    expect(getRMS(buffer)).toBe(0)
  })

  it("calculates correct RMS for known signal", () => {
    const buffer = new Float32Array(4)
    buffer[0] = 1
    buffer[1] = -1
    buffer[2] = 1
    buffer[3] = -1
    expect(getRMS(buffer)).toBe(1)
  })
})

describe("getMedianFrequency", () => {
  it("returns 0 for empty array", () => {
    expect(getMedianFrequency([])).toBe(0)
  })

  it("returns single value for one-element array", () => {
    expect(getMedianFrequency([440])).toBe(440)
  })

  it("returns median for odd-length array", () => {
    expect(getMedianFrequency([100, 440, 200])).toBe(200)
  })

  it("returns average of middle two for even-length array", () => {
    expect(getMedianFrequency([100, 200, 300, 400])).toBe(250)
  })
})

describe("isFrequencyConsistent", () => {
  it("returns true with fewer than 2 recent readings", () => {
    expect(isFrequencyConsistent(440, [])).toBe(true)
    expect(isFrequencyConsistent(440, [440])).toBe(true)
  })

  it("returns true for consistent frequency", () => {
    expect(isFrequencyConsistent(442, [440, 441, 439])).toBe(true)
  })

  it("returns false for wildly different frequency", () => {
    expect(isFrequencyConsistent(880, [440, 441, 439])).toBe(false)
  })
})

describe("centsFromFrequencies", () => {
  it("returns 0 for identical frequencies", () => {
    expect(centsFromFrequencies(440, 440)).toBe(0)
  })

  it("returns ~100 cents for a semitone up", () => {
    const result = centsFromFrequencies(466.16, 440)
    expect(result).toBeGreaterThanOrEqual(99)
    expect(result).toBeLessThanOrEqual(101)
  })
})

describe("correctOctaveError", () => {
  it("returns original frequency with fewer than 3 recent readings", () => {
    expect(correctOctaveError(880, [440, 441])).toBe(880)
  })

  it("corrects octave-up error", () => {
    const result = correctOctaveError(880, [440, 441, 439])
    expect(result).toBe(440)
  })

  it("corrects octave-down error", () => {
    const result = correctOctaveError(220, [440, 441, 439])
    expect(result).toBe(440)
  })

  it("does not correct non-octave frequency", () => {
    expect(correctOctaveError(660, [440, 441, 439])).toBe(660)
  })
})

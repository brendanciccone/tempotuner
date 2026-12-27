import { describe, expect, it, vi, beforeEach, afterEach } from "vitest"
import { renderHook, act, waitFor } from "@testing-library/react"

// ----------------------------------------------------------------
// Mock browser APIs that don't exist in jsdom (mirrors use-tuner.test.ts
// setup; kept local so the two suites can be run independently).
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
  // properties from the real one when present). This avoids mutating the
  // original object — if we assigned getUserMedia in-place, the captured
  // descriptor's `.value` would still point at the mutated object, defeating
  // the restoration logic in afterEach.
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
// useTuner orchestration tests
// ----------------------------------------------------------------

import { reloadSettings } from "@/utils/settings"
import { useTuner } from "@/hooks/use-tuner"
import { detectPitchYIN } from "@/utils/audio-processing"

describe("useTuner", () => {
  it("transitions from isInitializing to ready on successful mount", async () => {
    const { result, unmount } = renderHook(() => useTuner())

    // Initial render: mount effect hasn't resolved yet
    expect(result.current[0].isInitializing).toBe(true)
    expect(result.current[0].error).toBeNull()
    expect(result.current[0].needsUserGesture).toBe(false)

    await waitFor(() => {
      expect(result.current[0].isInitializing).toBe(false)
    })

    expect(result.current[0].error).toBeNull()
    expect(result.current[0].needsUserGesture).toBe(false)
    expect(mockGetUserMedia).toHaveBeenCalled()

    unmount()
  })

  it("surfaces needsUserGesture when AudioContext stays suspended (iOS Safari path)", async () => {
    vi.stubGlobal("AudioContext", createMockAudioContext({ state: "suspended" }))

    const { result, unmount } = renderHook(() => useTuner())

    await waitFor(() => {
      expect(result.current[0].isInitializing).toBe(false)
    })

    expect(result.current[0].needsUserGesture).toBe(true)
    expect(result.current[0].error).toBeNull()

    unmount()
  })

  it("startWithGesture clears needsUserGesture when resume succeeds", async () => {
    // Mimic iOS Safari: resume() outside a user gesture resolves but leaves
    // state="suspended"; resume() inside a gesture actually transitions to
    // "running".
    let currentState = "suspended"
    let inGesture = false
    class iOSLikeContext {
      get state() {
        return currentState
      }
      sampleRate = 44100
      resume = vi.fn().mockImplementation(async () => {
        if (inGesture) currentState = "running"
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
    vi.stubGlobal("AudioContext", iOSLikeContext)

    const { result, unmount } = renderHook(() => useTuner())

    await waitFor(() => {
      expect(result.current[0].needsUserGesture).toBe(true)
    })

    inGesture = true
    await act(async () => {
      await result.current[1].startWithGesture()
    })

    expect(result.current[0].needsUserGesture).toBe(false)

    unmount()
  })

  it("prompts when a call interrupts the audio, and clears the prompt when it ends", async () => {
    // iOS parks the context while the page stays visible, so no
    // visibilitychange fires. The analyser then repeats its last frame, which
    // left the last note frozen on the panel.
    const contexts: Array<{ state: string; onstatechange: (() => void) | null }> = []
    const BaseContext = createMockAudioContext()
    vi.stubGlobal(
      "AudioContext",
      class extends BaseContext {
        onstatechange: (() => void) | null = null
        constructor() {
          super()
          contexts.push(this)
        }
      },
    )
    mockGetFloatTimeDomainData.mockImplementation((buffer: Float32Array) => {
      for (let i = 0; i < buffer.length; i++) buffer[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / 44100)
    })

    const { result, unmount } = renderHook(() => useTuner())
    await waitFor(() => expect(result.current[0].currentNoteWithoutOctave).toBe("A"))

    const changeState = (state: string) =>
      act(() => {
        contexts[0].state = state
        contexts[0].onstatechange?.()
      })

    changeState("interrupted")
    expect(result.current[0].needsUserGesture).toBe(true)
    expect(result.current[0].currentNoteWithoutOctave).toBeNull()

    changeState("running")
    expect(result.current[0].needsUserGesture).toBe(false)
    await waitFor(() => expect(result.current[0].currentNoteWithoutOctave).toBe("A"))

    unmount()
    mockGetFloatTimeDomainData.mockReset()
  })

  it("reports a microphone that is unplugged while the tuner is running", async () => {
    // Regression: the track ended silently and the panel said "awaiting
    // signal" for ever, with no way to retry.
    const track: { stop: () => void; onended?: () => void } = { stop: mockTrackStop }
    mockGetUserMedia.mockResolvedValue({ getTracks: () => [track] })
    mockGetFloatTimeDomainData.mockImplementation((buffer: Float32Array) => {
      for (let i = 0; i < buffer.length; i++) buffer[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / 44100)
    })

    const { result, unmount } = renderHook(() => useTuner())
    await waitFor(() => expect(result.current[0].currentNoteWithoutOctave).toBe("A"))

    act(() => track.onended?.())
    expect(result.current[0].error).toMatch(/disconnected/i)
    expect(result.current[0].currentNoteWithoutOctave).toBeNull()

    // Nothing listens any more.
    mockGetFloatTimeDomainData.mockClear()
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
    expect(mockGetFloatTimeDomainData).not.toHaveBeenCalled()

    unmount()
    mockGetFloatTimeDomainData.mockReset()
  })

  it("surfaces a permission error to state and exposes retry()", async () => {
    mockGetUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))

    const { result, unmount } = renderHook(() => useTuner())

    await waitFor(() => {
      expect(result.current[0].error).toMatch(/access denied/i)
    })

    expect(result.current[0].isInitializing).toBe(false)
    expect(result.current[0].needsUserGesture).toBe(false)

    unmount()
  })

  it("retry() clears the error and re-attempts initialisation", async () => {
    mockGetUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))

    const { result, unmount } = renderHook(() => useTuner())

    await waitFor(() => {
      expect(result.current[0].error).toMatch(/access denied/i)
    })

    // User changes browser permission; retry succeeds.
    mockGetUserMedia.mockResolvedValueOnce(mockStream)

    await act(async () => {
      await result.current[1].retry()
    })

    // Wrap in waitFor — retry() awaits cleanupResources() + initialise(), and the
    // setIsInitializing(false) call lands on a later microtask via act's flush.
    await waitFor(() => {
      expect(result.current[0].error).toBeNull()
      expect(result.current[0].isInitializing).toBe(false)
    })
    // Both attempts should have called getUserMedia (the second is the retry).
    expect(mockGetUserMedia).toHaveBeenCalledTimes(2)

    unmount()
  })

  it("settings actions update state without re-initialising the analyzer", async () => {
    const { result, unmount } = renderHook(() => useTuner())

    await waitFor(() => {
      expect(result.current[0].isInitializing).toBe(false)
    })

    const callsBefore = mockGetUserMedia.mock.calls.length

    act(() => {
      result.current[1].toggleNotation()
    })
    expect(result.current[0].useFlats).toBe(true)

    act(() => {
      result.current[1].toggleOctaveDisplay()
    })
    expect(result.current[0].showOctave).toBe(true)

    act(() => {
      result.current[1].adjustReferenceFreq(0.5)
    })
    expect(result.current[0].referenceFreq).toBe(440.5)

    act(() => {
      result.current[1].resetReferenceFreq()
    })
    expect(result.current[0].referenceFreq).toBe(440.0)

    // No new mic re-requests fired by any of the settings actions.
    expect(mockGetUserMedia.mock.calls.length).toBe(callsBefore)

    unmount()
  })

  it("shows a slightly flat A0, the lowest note the tuner reads", async () => {
    // Regression: the hook dropped anything at or below exactly 27.5Hz, so
    // the bottom piano key read as nothing the moment it went flat.
    const sampleRate = 44100
    const frequency = 27.5 * 2 ** (-10 / 1200)
    mockGetFloatTimeDomainData.mockImplementation((buffer: Float32Array) => {
      for (let i = 0; i < buffer.length; i++) {
        const t = i / sampleRate
        buffer[i] =
          0.4 * Math.sin(2 * Math.PI * frequency * t) +
          0.2 * Math.sin(2 * Math.PI * 2 * frequency * t) +
          0.1 * Math.sin(2 * Math.PI * 3 * frequency * t)
      }
    })

    const { result, unmount } = renderHook(() => useTuner())

    await waitFor(
      () => {
        expect(result.current[0].currentNoteWithoutOctave).toBe("A")
      },
      { timeout: 3000 },
    )
    expect(result.current[0].tuningStatus).toBe("flat")

    unmount()
  })

  // From close to the microphone down to a guitar across the room. The quiet
  // ones regress: a fixed level cut-off used to drop anything under 0.03.
  it.each([0.1, 0.05, 0.01, 0.002])("reads a note of amplitude %d that was sounding before it started", async (amplitude) => {
    // The analyser fills from the end, so the first frames are part silence.
    const samplesPerFrame = Math.round(44100 * 0.035)
    let frames = 0
    mockGetFloatTimeDomainData.mockImplementation((buffer: Float32Array) => {
      frames += 1
      const silentUntil = buffer.length - frames * samplesPerFrame
      for (let i = 0; i < buffer.length; i++) {
        buffer[i] = i < silentUntil ? 0 : amplitude * Math.sin((2 * Math.PI * 440 * i) / 44100)
      }
    })

    const { result, unmount } = renderHook(() => useTuner())

    await waitFor(() => expect(result.current[0].currentNote).toBe("A4"), { timeout: 3000 })

    unmount()
  })

  const hear = (frequency: number, amplitude = 0.2) => {
    mockGetFloatTimeDomainData.mockImplementation((buffer: Float32Array) => {
      for (let i = 0; i < buffer.length; i++) {
        buffer[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / 44100)
      }
    })
  }

  it("reads against the strings of the chosen instrument", async () => {
    // A low E two semitones flat: a D in tune to a chromatic tuner.
    hear(73.42)
    const { result, unmount } = renderHook(() => useTuner())
    await waitFor(() => expect(result.current[0].currentNote).toBe("D2"), { timeout: 3000 })
    expect(result.current[0].tuningStatus).toBe("in-tune")

    act(() => result.current[1].setInstrument("guitar"))
    await waitFor(() => expect(result.current[0].currentNote).toBe("E2"), { timeout: 3000 })
    expect(result.current[0]).toMatchObject({ tuningStatus: "flat", cents: -200 })

    unmount()
  })

  it("does not read the app's own reference tone, nor its tail", async () => {
    hear(440)
    const { result, rerender, unmount } = renderHook(({ paused }) => useTuner(paused), {
      initialProps: { paused: false },
    })
    await waitFor(() => expect(result.current[0].currentNote).toBe("A4"), { timeout: 3000 })
    expect(result.current[0].inputLevel).toBeGreaterThan(0)

    rerender({ paused: true })
    expect(result.current[0]).toMatchObject({ signalDetected: false, inputLevel: 0 })

    rerender({ paused: false })
    // Neither what the microphone heard before the tone, nor the tone as it
    // comes back late from a Bluetooth speaker.
    expect(result.current[0]).toMatchObject({ currentNote: null, inputLevel: 0 })
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)))
    expect(result.current[0]).toMatchObject({ currentNote: null, inputLevel: 0 })
    await waitFor(() => expect(result.current[0].currentNote).toBe("A4"), { timeout: 3000 })

    unmount()
  })

  it("remembers the settings on the next visit", async () => {
    const first = renderHook(() => useTuner())
    act(() => {
      first.result.current[1].adjustReferenceFreq(2)
      first.result.current[1].toggleNotation()
    })
    first.unmount()
    reloadSettings()

    const second = renderHook(() => useTuner())
    expect(second.result.current[0]).toMatchObject({ referenceFreq: 442, useFlats: true })
    second.unmount()
  })

  it("shows no note for noise, however loud", async () => {
    let seed = 1
    mockGetFloatTimeDomainData.mockImplementation((buffer: Float32Array) => {
      for (let i = 0; i < buffer.length; i++) {
        seed = (seed * 16807) % 2147483647
        buffer[i] = (seed / 2147483647 - 0.5) * 0.8
      }
    })

    const { result, unmount } = renderHook(() => useTuner())
    await waitFor(() => expect(result.current[0].isInitializing).toBe(false))
    await act(() => new Promise((resolve) => setTimeout(resolve, 500)))

    expect(mockGetFloatTimeDomainData.mock.calls.length).toBeGreaterThan(5)
    expect(result.current[0].currentNote).toBeNull()

    unmount()
  })

  describe("with a clock", () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    /** What the microphone hears from now on: a sine at each frame's frequency, or nothing for 0. */
    const hear = (amplitude: number, frequency: (frame: number) => number) => {
      let frame = 0
      mockGetFloatTimeDomainData.mockImplementation((buffer: Float32Array) => {
        const step = (2 * Math.PI * frequency(frame++)) / 44100
        for (let i = 0; i < buffer.length; i++) buffer[i] = amplitude * Math.sin(step * i)
      })
    }
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

    it("clears quiet hum from the panel, and forgets it when the microphone changes", async () => {
      hear(0.003, () => 100)
      const { result, unmount } = renderHook(() => useTuner())
      await pass(3000)
      expect(result.current[0].currentNote).toBe("G2")
      await pass(8000)
      expect(result.current[0].currentNote).toBeNull()

      await act(async () => result.current[1].retry())
      await pass(3000)
      expect(result.current[0].currentNote).toBe("G2")
      unmount()
    })

    it("keeps showing a soft tune for as long as it is played", async () => {
      const notes = [262, 294, 330, 349, 392, 440]
      hear(0.003, (frame) => notes[Math.floor(frame / 30) % notes.length])
      const { result, unmount } = renderHook(() => useTuner())
      await pass(14500)
      expect(result.current[0].currentNote).not.toBeNull()
      unmount()
    })

    it("follows a string plucked an octave higher", async () => {
      let frame = 0
      mockGetFloatTimeDomainData.mockImplementation((buffer: Float32Array) => {
        const [frequency, age] = frame < 50 ? [82.41, frame] : [164.81, frame - 50]
        frame++
        for (let i = 0; i < buffer.length; i++) {
          buffer[i] = 0.1 * 0.96 ** age * Math.sin((2 * Math.PI * frequency * i) / 44100)
        }
      })
      const { result, unmount } = renderHook(() => useTuner())
      await pass(1500)
      expect(result.current[0].currentNote).toBe("E2")
      await pass(1000)
      expect(result.current[0].currentNote).toBe("E3")
      unmount()
    })

    it("hears a pluck against the quiet before it, and puts right a start read an octave low", async () => {
      let frame = 0
      mockGetFloatTimeDomainData.mockImplementation((buffer: Float32Array) => {
        const age = frame++ - 20
        for (let i = 0; i < buffer.length; i++) {
          buffer[i] = age < 0 ? 0.001 * ((Math.sin(i * 12.9898 + frame) * 43758.5453) % 1) : 0.1 * Math.sin((2 * Math.PI * (age < 5 ? 196 : 392) * i) / 44100)
        }
      })
      const { result, unmount } = renderHook(() => useTuner())
      await pass(20 * 35 + 5 * 35 + 600)
      expect(result.current[0].currentNote).toBe("G4")
      unmount()
    })

    // Regression: an acoustic guitar's low E loses its first harmonic seconds
    // before its second, and the panel then said E3 on a string left to ring.
    it("keeps a string in its octave once its second harmonic outlasts its first", async () => {
      const ring = (buffer: Float32Array, age: number) => {
        const [first, second] = [0.1 * 0.93 ** age, 0.1 * 0.985 ** age]
        for (let i = 0; i < buffer.length; i++) {
          const phase = (2 * Math.PI * 82.41 * i) / 44100
          buffer[i] = first * Math.sin(phase) + second * Math.sin(2 * phase)
        }
        return buffer
      }
      let frame = 0
      mockGetFloatTimeDomainData.mockImplementation((buffer: Float32Array) => void ring(buffer, frame++))
      const { result, unmount } = renderHook(() => useTuner())
      await pass(1000)
      expect(result.current[0].currentNote).toBe("E2")
      await pass(4000)
      expect(detectPitchYIN(ring(new Float32Array(8192), frame) as Float32Array<ArrayBuffer>, 44100)).toBeCloseTo(164.8, 0)
      expect(result.current[0].currentNote).toBe("E2")
      unmount()
    })

    it("shows nothing for a pitch that keeps breaking up", async () => {
      hear(0.1, (frame) => (frame % 3 === 2 ? 0 : 440))
      const { result, unmount } = renderHook(() => useTuner())
      await pass(2000)
      expect(result.current[0].currentNote).toBeNull()
      unmount()
    })
  })

  it("unmount stops the underlying media-stream tracks", async () => {
    const { result, unmount } = renderHook(() => useTuner())

    await waitFor(() => {
      expect(result.current[0].isInitializing).toBe(false)
    })

    expect(mockTrackStop).not.toHaveBeenCalled()

    unmount()

    // Cleanup is fire-and-forget on unmount but resolves quickly with mocked close().
    await waitFor(() => {
      expect(mockTrackStop).toHaveBeenCalled()
    })
  })

  it("releases a microphone granted after the tuner unmounted", async () => {
    // Regression: switching to the Tempo tab while the permission prompt was
    // still open unmounted the tuner first and granted the mic second. The late
    // stream was never stopped, so the recording indicator stayed on for the
    // rest of the visit.
    let grant: (stream: typeof mockStream) => void = () => {
      throw new Error("getUserMedia was not called")
    }
    mockGetUserMedia.mockImplementation(
      () => new Promise<typeof mockStream>((resolve) => (grant = resolve)),
    )

    const { unmount } = renderHook(() => useTuner())
    await waitFor(() => expect(mockGetUserMedia).toHaveBeenCalled())

    unmount()
    await waitFor(() => expect(mockAudioContextClose).toHaveBeenCalled())
    grant(mockStream)

    await waitFor(() => {
      expect(mockTrackStop).toHaveBeenCalledTimes(1)
    })
    expect(mockSourceConnect).not.toHaveBeenCalled()
  })

  it("clears the error as soon as Try again is clicked", async () => {
    // Regression: the fault and its button stayed up until the old
    // AudioContext's close() resolved, so the click looked ignored and invited
    // a second one.
    mockGetUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))

    const { result, unmount } = renderHook(() => useTuner())
    await waitFor(() => {
      expect(result.current[0].error).toMatch(/access denied/i)
    })

    let finishClose: () => void = () => {
      throw new Error("close() was not called")
    }
    mockAudioContextClose.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishClose = resolve)),
    )

    let retryDone: Promise<void> = Promise.resolve()
    act(() => {
      retryDone = result.current[1].retry()
    })
    expect(result.current[0].error).toBeNull()
    expect(result.current[0].isInitializing).toBe(true)

    await act(async () => {
      finishClose()
      await retryDone
    })
    expect(result.current[0].isInitializing).toBe(false)

    unmount()
  })

  it("does not reopen the microphone when the tuner unmounts during a retry", async () => {
    // Regression: retry() awaits the old AudioContext's close() before
    // initialising again. Switching to the Tempo tab inside that window
    // unmounted the tuner with nothing left to release, then the retry resumed
    // and opened a microphone stream that no cleanup would ever stop.
    mockGetUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))

    const { result, unmount } = renderHook(() => useTuner())
    await waitFor(() => {
      expect(result.current[0].error).toMatch(/access denied/i)
    })

    let finishClose: () => void = () => {
      throw new Error("close() was not called")
    }
    mockAudioContextClose.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishClose = resolve)),
    )

    let retryDone: Promise<void> = Promise.resolve()
    act(() => {
      retryDone = result.current[1].retry()
    })
    unmount()
    finishClose()
    await retryDone

    expect(mockGetUserMedia).toHaveBeenCalledTimes(1)
    expect(mockSourceConnect).not.toHaveBeenCalled()
  })

  it("lets only the newest retry initialise when retry() is called twice", async () => {
    // Regression: a second retry started while the first was waiting on
    // close() found nothing left to close, so it created a new AudioContext
    // before the old one had closed. Both retries then initialised the same
    // analyzer, each requesting its own stream, and the later grant
    // overwrote the earlier one with nothing left to stop it.
    let contextsCreated = 0
    const BaseContext = createMockAudioContext()
    vi.stubGlobal(
      "AudioContext",
      class extends BaseContext {
        constructor() {
          super()
          contextsCreated++
        }
      },
    )
    mockGetUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))

    const { result, unmount } = renderHook(() => useTuner())
    await waitFor(() => {
      expect(result.current[0].error).toMatch(/access denied/i)
    })

    let finishClose: () => void = () => {
      throw new Error("close() was not called")
    }
    mockAudioContextClose.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishClose = resolve)),
    )
    const grants: Array<() => void> = []
    const streamStops: Array<ReturnType<typeof vi.fn>> = []
    mockGetUserMedia.mockImplementation(() => {
      const stop = vi.fn()
      streamStops.push(stop)
      return new Promise((resolve) => grants.push(() => resolve({ getTracks: () => [{ stop }] })))
    })

    // Both calls land while the old context's close() is still pending.
    let firstRetry: Promise<void> = Promise.resolve()
    let secondRetry: Promise<void> = Promise.resolve()
    act(() => {
      firstRetry = result.current[1].retry()
    })
    act(() => {
      secondRetry = result.current[1].retry()
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(contextsCreated).toBe(1)
    expect(grants).toHaveLength(0)

    finishClose()
    await waitFor(() => expect(grants).toHaveLength(1))
    // Let a stale retry run as far as it will before any grant arrives.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    grants.forEach((grant) => grant())
    await act(async () => {
      await Promise.all([firstRetry, secondRetry])
    })

    expect(result.current[0].error).toBeNull()
    expect(result.current[0].isInitializing).toBe(false)
    expect(contextsCreated).toBe(2)
    // The mount's denied request plus the second retry's — nothing from the first.
    expect(mockGetUserMedia).toHaveBeenCalledTimes(2)
    expect(mockSourceConnect).toHaveBeenCalledTimes(1)

    unmount()
    await waitFor(() => {
      expect(streamStops[0]).toHaveBeenCalled()
    })
  })
})

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import Tuner from "@/components/tuner"
import { useReferenceTone } from "@/hooks/use-reference-tone"
import { useTuner, type TunerActions, type TunerState } from "@/hooks/use-tuner"
import { pick } from "@/tests/helpers/pick"
import { mockWakeLock } from "@/tests/helpers/wake-lock"

vi.mock("@/hooks/use-tuner")
vi.mock("@/hooks/use-reference-tone")

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const LISTENING: TunerState = {
  currentFrequency: null,
  displayFrequency: null,
  currentNote: null,
  currentNoteWithoutOctave: null,
  currentOctave: null,
  tuningStatus: null,
  cents: 0,
  signalDetected: false,
  error: null,
  inputLevel: 0,
  instrument: "any",
  useFlats: false,
  showOctave: false,
  referenceFreq: 440,
  isNoteLocked: false,
  needsUserGesture: false,
  isInitializing: false,
}

const ACTIONS: TunerActions = {
  setInstrument: vi.fn(),
  toggleNotation: vi.fn(),
  toggleOctaveDisplay: vi.fn(),
  adjustReferenceFreq: vi.fn(),
  resetReferenceFreq: vi.fn(),
  startWithGesture: vi.fn(),
  retry: vi.fn(),
}

type Tone = ReturnType<typeof useReferenceTone>

const TONE: Tone = { playingNote: null, toneError: null, toggleTone: vi.fn(), stopTone: vi.fn() }

const renderTuner = (state: Partial<TunerState> = {}, tone: Partial<Tone> = {}) => {
  vi.mocked(useTuner).mockReturnValue([{ ...LISTENING, ...state }, ACTIONS])
  vi.mocked(useReferenceTone).mockReturnValue({ ...TONE, ...tone })
  return render(<Tuner />)
}

const READING_A2: Partial<TunerState> = {
  instrument: "guitar",
  signalDetected: true,
  currentNote: "A2",
  currentNoteWithoutOctave: "A",
  displayFrequency: 108,
  cents: -32,
  tuningStatus: "flat",
}

const toneKeys = () => within(screen.getByRole("group", { name: "Reference tone" })).getAllByRole("button")

describe("tuner display while there is no note", () => {
  it.each([
    ["Play a note", {}],
    ["Starting", { isInitializing: true }],
    ["Standby", { needsUserGesture: true }],
    ["Not listening", { error: "Microphone access denied." }],
  ])("says %s", (text, state) => {
    // It once asked for a note while the microphone was blocked.
    renderTuner(state)

    expect(screen.getAllByRole("status").map((status) => status.textContent)).toContain(text)
    if (text !== "Play a note") expect(screen.queryByText("Play a note")).toBeNull()
  })
})

describe("microphone level", () => {
  it("lights as many segments as the input is loud, while waiting for a note", () => {
    renderTuner({ inputLevel: 3 })
    const meter = screen.getByRole("meter", { name: "Microphone level" })
    expect(meter).toHaveAttribute("aria-valuenow", "3")
    expect(meter.querySelectorAll('[data-lit="true"]')).toHaveLength(3)
    expect(meter.querySelectorAll('[data-lit="false"]')).toHaveLength(2)
  })

  it.each([
    ["a note is showing", READING_A2, {}],
    ["the microphone is blocked", { error: "Microphone access denied." }, {}],
    ["a tone plays", {}, { playingNote: "E2" }],
  ])("is gone while %s", (_, state, tone) => {
    renderTuner(state, tone)
    expect(screen.queryByRole("meter")).toBeNull()
  })
})

describe("reference tone keys", () => {
  it.each([
    ["any", "Chromatic tuner", ["Play A4"]],
    ["guitar", "Guitar tuner", ["Play E2", "Play A2", "Play D3", "Play G3", "Play B3", "Play E4"]],
    ["bass", "Bass tuner", ["Play E1", "Play A1", "Play D2", "Play G2"]],
  ] as const)("offers the open strings for %s", (instrument, title, names) => {
    renderTuner({ instrument })
    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument()
    expect(toneKeys().map((key) => key.textContent)).toEqual(names)
  })

  it("plays the string pressed, and says whether the microphone is live", () => {
    renderTuner({ instrument: "guitar" })
    fireEvent.click(screen.getByRole("button", { name: "Play D3" }))
    expect(TONE.toggleTone).toHaveBeenLastCalledWith(expect.objectContaining({ note: "D3" }), true)
    cleanup()

    renderTuner({ error: "Microphone access denied." })
    fireEvent.click(screen.getByRole("button", { name: "Play A4" }))
    expect(TONE.toggleTone).toHaveBeenLastCalledWith(expect.objectContaining({ note: "A4" }), false)
  })

  it("holds the key down, names the note and stops reading while a tone plays", () => {
    renderTuner(READING_A2, { playingNote: "E2" })

    expect(vi.mocked(useTuner)).toHaveBeenLastCalledWith(true)
    expect(screen.getByRole("status")).toHaveTextContent("Playing E2")
    expect(screen.queryByText("108.0 Hz")).toBeNull()
    expect(toneKeys().map((key) => key.getAttribute("aria-pressed"))).toEqual(["true", ...Array(5).fill("false")])
    expect(screen.getByRole("button", { name: "Play A2" })).toBeInTheDocument()
  })

  it.each([
    ["flat", "Play A2, tune up", ".lamp-arrow"],
    ["sharp", "Play A2, tune down", ".lamp-arrow"],
    ["in-tune", "Play A2, in tune", ".lamp-tick"],
  ] as const)("marks the string being tuned when it is %s, by shape as well as colour", (tuningStatus, name, mark) => {
    const { container } = renderTuner({ ...READING_A2, tuningStatus })
    expect(container.querySelectorAll(".lamp-arrow, .lamp-tick")).toHaveLength(1)
    expect(screen.getByRole("button", { name }).querySelector(mark)).not.toBeNull()
    expect(vi.mocked(useTuner)).toHaveBeenLastCalledWith(false)
  })

  it("marks no string for a note that is not one of them, nor on the chromatic tuner", () => {
    const { container, unmount } = renderTuner({ ...READING_A2, currentNote: "C6" })
    expect(container.querySelector(".lamp-arrow, .lamp-tick")).toBeNull()
    unmount()

    renderTuner({ ...READING_A2, instrument: "any", currentNote: "A4" })
    expect(document.querySelector(".lamp-arrow, .lamp-tick")).toBeNull()
  })

  it("says when a tone cannot play", () => {
    renderTuner({}, { toneError: "Couldn't play the tone." })
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't play the tone.")
    // On the readout too: on a sideways phone the message is off the screen.
    expect(screen.getByRole("status")).toHaveTextContent("Tone failed")
  })

  it.each([
    ["Try again, retry microphone access", { error: "Microphone access denied." }, ACTIONS.retry],
    ["Tap to start tuner", { needsUserGesture: true }, ACTIONS.startWithGesture],
  ])("stops the tone before the microphone starts, on %s", (name, state, start) => {
    // On an iPhone a tone played for media would end the capture.
    renderTuner(state, { playingNote: "A4" })
    fireEvent.click(screen.getByRole("button", { name }))

    expect(TONE.stopTone).toHaveBeenCalledTimes(1)
    expect(vi.mocked(TONE.stopTone).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(start).mock.invocationCallOrder[0],
    )
  })
})

describe("tuner order", () => {
  // What is read out and tabbed through has to follow what is on screen, and
  // the message about a tone must not move the keys it says to press again.
  it("puts the keys, the instrument, the message about the keys and the settings in that order", () => {
    renderTuner({ instrument: "guitar", referenceFreq: 441 }, { toneError: "Couldn't play the tone." })
    const parts = [
      ...toneKeys(),
      screen.getByRole("combobox", { name: "Instrument" }),
      screen.getByRole("alert"),
      screen.getByRole("switch", { name: "Use flats" }),
      screen.getByRole("button", { name: /^Reset/ }),
    ]
    parts.slice(1).forEach((part, i) => {
      expect(parts[i].compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
    expect(document.querySelector("[class*='order-']:not([class*='border-'])")).toBeNull()
  })
})

describe("instrument menu", () => {
  it("changes the instrument, and stops a tone from the old one", () => {
    renderTuner()
    pick("Instrument", "Bass")
    expect(ACTIONS.setInstrument).toHaveBeenCalledExactlyOnceWith("bass")
    expect(TONE.stopTone).toHaveBeenCalled()
  })
})

describe("tuner screen lock", () => {
  const FIVE_MINUTES = 5 * 60 * 1000
  let screenLock: ReturnType<typeof mockWakeLock>

  beforeEach(() => {
    vi.useFakeTimers()
    screenLock = mockWakeLock()
  })
  afterEach(() => {
    screenLock.restore()
    vi.useRealTimers()
  })

  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const show = async (view: ReturnType<typeof render>, state: Partial<TunerState>) => {
    vi.mocked(useTuner).mockReturnValue([{ ...LISTENING, ...state }, ACTIONS])
    await act(async () => view.rerender(<Tuner />))
  }

  it("lets the screen sleep after five minutes without a note", async () => {
    const view = renderTuner()
    await pass(FIVE_MINUTES - 1000)
    expect(screenLock.held()).toBe(1)
    await show(view, READING_A2)
    await pass(FIVE_MINUTES * 2)
    expect(screenLock.held()).toBe(1)
    await show(view, {})
    await pass(FIVE_MINUTES - 1000)
    expect(screenLock.held()).toBe(1)
    await pass(1000)
    expect(screenLock.held()).toBe(0)
  })

  it("counts them from when it starts listening, however long the prompt was up", async () => {
    const view = renderTuner({ needsUserGesture: true })
    await pass(FIVE_MINUTES * 2)
    expect(screenLock.request).not.toHaveBeenCalled()
    await show(view, {})
    expect(screenLock.held()).toBe(1)
    await pass(FIVE_MINUTES - 1000)
    expect(screenLock.held()).toBe(1)
  })
})

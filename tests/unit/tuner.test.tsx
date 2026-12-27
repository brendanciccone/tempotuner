import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import Tuner from "@/components/tuner"
import { useTuner, type TunerActions, type TunerState } from "@/hooks/use-tuner"

vi.mock("@/hooks/use-tuner")

afterEach(cleanup)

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
  useFlats: false,
  showOctave: false,
  referenceFreq: 440,
  isNoteLocked: false,
  needsUserGesture: false,
  isInitializing: false,
}

const ACTIONS: TunerActions = {
  toggleNotation: vi.fn(),
  toggleOctaveDisplay: vi.fn(),
  adjustReferenceFreq: vi.fn(),
  resetReferenceFreq: vi.fn(),
  startWithGesture: vi.fn(),
  retry: vi.fn(),
}

describe("tuner display while there is no note", () => {
  it.each([
    ["Play a note", {}],
    ["Starting", { isInitializing: true }],
    ["Standby", { needsUserGesture: true }],
    ["Not listening", { error: "Microphone access denied." }],
  ])("says %s", (text, state) => {
    // It once asked for a note while the microphone was blocked.
    vi.mocked(useTuner).mockReturnValue([{ ...LISTENING, ...state }, ACTIONS])
    render(<Tuner />)

    expect(screen.getAllByRole("status").map((status) => status.textContent)).toContain(text)
    if (text !== "Play a note") expect(screen.queryByText("Play a note")).toBeNull()
  })
})

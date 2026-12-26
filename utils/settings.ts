import { INSTRUMENT_IDS, type InstrumentId } from "@/utils/instruments"
import { CLICKS_PER_BEAT, TIME_SIGNATURES, type ClicksPerBeat, type TimeSignature } from "@/utils/metronome-timing"
import { DEFAULT_A4_FREQ, MAX_A4_FREQ, MIN_A4_FREQ } from "@/utils/note-utils"

/**
 * What the app remembers between visits, in this browser's localStorage and
 * nowhere else. src/pages/privacy.astro lists these, so change both together.
 */
export interface Settings {
  referenceFreq: number
  useFlats: boolean
  showOctave: boolean
  instrument: InstrumentId
  /** Null until a tempo has been tapped or set. */
  tempo: number | null
  timeSignature: TimeSignature
  clicksPerBeat: ClicksPerBeat
}

export const DEFAULT_SETTINGS: Settings = {
  referenceFreq: DEFAULT_A4_FREQ,
  useFlats: false,
  showOctave: false,
  instrument: "any",
  tempo: null,
  timeSignature: "4/4",
  clicksPerBeat: 1,
}

const STORAGE_KEY = "tempotuner"

const oneOf =
  <T>(allowed: readonly T[]) =>
  (value: unknown): value is T =>
    allowed.some((item) => item === value)
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean"

/** Storage is outside the app's control, so every value is checked on the way in. */
const IS_VALID: { [K in keyof Settings]: (value: unknown) => value is Settings[K] } = {
  referenceFreq: (value): value is number =>
    typeof value === "number" && value >= MIN_A4_FREQ && value <= MAX_A4_FREQ,
  useFlats: isBoolean,
  showOctave: isBoolean,
  instrument: oneOf(INSTRUMENT_IDS),
  tempo: (value): value is number | null =>
    value === null || (typeof value === "number" && Number.isInteger(value) && value > 0),
  timeSignature: oneOf(TIME_SIGNATURES),
  clicksPerBeat: oneOf(CLICKS_PER_BEAT),
}

const readStorage = (): Settings => {
  let stored: unknown
  try {
    stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null")
  } catch {
    // Storage is blocked, or holds something that is not ours.
  }
  const settings = { ...DEFAULT_SETTINGS }
  if (typeof stored !== "object" || stored === null) return settings

  const values = stored as Record<string, unknown>
  const copy = <K extends keyof Settings>(key: K) => {
    const value = values[key]
    if (IS_VALID[key](value)) settings[key] = value
  }
  for (const key of Object.keys(IS_VALID) as (keyof Settings)[]) copy(key)
  return settings
}

// Read once, then kept in memory: the app works the same when storage is
// blocked, and a second open tab does not change this one while it plays.
let current: Settings | null = null
const listeners = new Set<() => void>()

export const getSettings = (): Settings => (current ??= readStorage())

export const setSetting = <K extends keyof Settings>(key: K, value: Settings[K]): void => {
  if (getSettings()[key] === value) return
  current = { ...getSettings(), [key]: value }
  try {
    // Written over what is stored now rather than over this tab's copy, so two
    // open tabs do not undo each other's other settings.
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readStorage(), [key]: value }))
  } catch {
    // Blocked or full: the setting still holds until the page closes.
  }
  listeners.forEach((listener) => listener())
}

export const subscribeToSettings = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Forget what was read, as a page load does. */
export const reloadSettings = (): void => {
  current = null
}

/**
 * The metronome's accent map and its scheduling arithmetic, kept as pure
 * functions because two consumers have to agree on them: the audio scheduler,
 * which decides what a beat SOUNDS like, and the beat indicator, which decides
 * what the same beat LOOKS like. Two copies of "is this beat accented?" would
 * drift the moment either side gained a meter, and the panel would show a
 * downbeat where the click did not put one.
 */

/** How loud a beat is within its measure. */
export type BeatAccent = "primary" | "secondary" | "regular"

export interface ClickVoice {
  type: OscillatorType
  frequency: number
  gain: number
}

/**
 * The accent of a beat within its measure.
 *
 * `beatIndex` is zero-based: 0 is the downbeat. A compound meter (6/8, 9/8,
 * 12/8) groups in threes, so every third beat carries a secondary accent.
 */
export const accentForBeat = (beatIndex: number, isCompoundMeter: boolean): BeatAccent => {
  if (!Number.isInteger(beatIndex) || beatIndex < 0) {
    throw new RangeError(`beatIndex must be a non-negative integer, got ${beatIndex}`)
  }

  if (beatIndex === 0) return "primary"
  if (isCompoundMeter && beatIndex % 3 === 0) return "secondary"
  return "regular"
}

/**
 * The three click voices. They are deliberately far apart in both timbre and
 * pitch: on a phone speaker a downbeat that differs only in gain is inaudible
 * against the room.
 */
const CLICK_VOICES: Record<BeatAccent, ClickVoice> = {
  primary: { type: "triangle", frequency: 880, gain: 0.7 }, // A5
  secondary: { type: "sine", frequency: 659.25, gain: 0.4 }, // E5
  regular: { type: "sine", frequency: 440, gain: 0.25 }, // A4
}

/** The clicks between beats: a short high tick, quiet enough not to pass for a beat. */
export const SUBDIVISION_VOICE: ClickVoice = { type: "sine", frequency: 1318.5, gain: 0.12 } // E6

export const clickVoiceForAccent = (accent: BeatAccent): ClickVoice => CLICK_VOICES[accent]

/**
 * How long to wait before painting a beat that has been scheduled to sound at
 * `scheduledTime` on the AudioContext clock.
 *
 * Clicks are scheduled up to 100ms ahead of the clock, so painting one at the
 * moment it is SCHEDULED lights the display before the sound arrives — at 240
 * BPM that is 40% of a beat, and the panel visibly runs ahead of the click.
 * Both arguments are AudioContext times, in seconds.
 */
export const beatPaintDelayMs = (scheduledTime: number, currentTime: number): number => {
  if (!Number.isFinite(scheduledTime) || !Number.isFinite(currentTime)) {
    throw new RangeError(
      `beat paint delay needs finite AudioContext times, got scheduled=${scheduledTime} current=${currentTime}`,
    )
  }

  // A beat already due (the scheduler ran late) paints immediately rather than
  // being pushed into the past.
  return Math.max(0, (scheduledTime - currentTime) * 1000)
}

/** A click this late, in seconds, still sounds; anything later is dropped. */
const LATE_CLICK_TOLERANCE_S = 0.05

/**
 * How many clicks to drop so the next one lands back on the grid.
 *
 * A phone that locks, or a throttled background tab, can stop the scheduler's
 * timer while the audio clock keeps running. Scheduling the backlog on return
 * would start every missed click at once, as one loud burst. All times are in
 * seconds, on the AudioContext clock.
 */
export const missedClicks = (nextNoteTime: number, currentTime: number, secondsPerClick: number): number => {
  if (!Number.isFinite(secondsPerClick) || secondsPerClick <= 0) {
    throw new RangeError(`secondsPerClick must be a positive finite number, got ${secondsPerClick}`)
  }
  const tooLateBy = currentTime - LATE_CLICK_TOLERANCE_S - nextNoteTime
  return tooLateBy > 0 ? Math.ceil(tooLateBy / secondsPerClick) : 0
}

/** The metronome's playable range. Tap tempo can read outside it. */
export const MIN_METRONOME_BPM = 40
export const MAX_METRONOME_BPM = 240

/**
 * The tempo the metronome actually plays for a requested BPM. Tap tempo can
 * report anything — 300 BPM is a real reading — but the click is limited to
 * the slider's range, so the two have to be kept apart rather than one
 * silently overwriting the other.
 */
export const clampMetronomeBpm = (bpm: number): number => {
  if (!Number.isFinite(bpm)) {
    throw new RangeError(`bpm must be finite, got ${bpm}`)
  }
  return Math.min(Math.max(MIN_METRONOME_BPM, bpm), MAX_METRONOME_BPM)
}

/** The meters on offer, in the groups the menu shows them in. */
export const TIME_SIGNATURE_GROUPS = [
  { label: "Common", signatures: ["2/4", "3/4", "4/4"] },
  { label: "Compound", signatures: ["6/8", "9/8", "12/8"] },
  { label: "Other", signatures: ["5/4", "7/8"] },
] as const

export type TimeSignature = (typeof TIME_SIGNATURE_GROUPS)[number]["signatures"][number]
export const TIME_SIGNATURES: readonly TimeSignature[] = TIME_SIGNATURE_GROUPS.flatMap(
  ({ signatures }): readonly TimeSignature[] => signatures,
)

/** One click on each beat, or each beat split in 2, 3 or 4. */
export const CLICKS_PER_BEAT = [1, 2, 3, 4] as const
export type ClicksPerBeat = (typeof CLICKS_PER_BEAT)[number]

/** Where the scheduler stands: the next click to play. */
export interface ClickPosition {
  /** The beat of the measure the click belongs to, zero-based. -1 leads in to the downbeat. */
  beat: number
  /** Which click of that beat it is. 0 is the beat itself. */
  click: number
}

/** The position `steps` clicks later. */
export const advanceClicks = (
  { beat, click }: ClickPosition,
  steps: number,
  clicksPerBeat: ClicksPerBeat,
  beatsPerMeasure: number,
): ClickPosition => {
  const next = beat * clicksPerBeat + click + steps
  const nextBeat = Math.floor(next / clicksPerBeat)
  return { beat: nextBeat % beatsPerMeasure, click: next - nextBeat * clicksPerBeat }
}

export interface TimeSignatureInfo {
  beatsPerMeasure: number
  isCompoundMeter: boolean
}

/**
 * Read "6/8"-style time signatures. Compound meters (6/8, 9/8, 12/8) group
 * their beats in threes; 7/8 is not compound, it is an odd meter.
 */
export const parseTimeSignature = (signature: string): TimeSignatureInfo => {
  const match = /^(\d+)\/(\d+)$/.exec(signature)
  const beatsPerMeasure = match ? Number(match[1]) : Number.NaN
  const noteValue = match ? Number(match[2]) : Number.NaN
  if (!Number.isInteger(beatsPerMeasure) || beatsPerMeasure < 1 || !Number.isInteger(noteValue) || noteValue < 1) {
    throw new RangeError(`time signature must look like "4/4", got "${signature}"`)
  }

  const isCompoundMeter = noteValue === 8 && beatsPerMeasure > 3 && beatsPerMeasure % 3 === 0
  return { beatsPerMeasure, isCompoundMeter }
}

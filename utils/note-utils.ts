// Notes with their corresponding frequencies (A4 = 440Hz)
export const NOTES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
export const NOTES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]

// Default reference frequency for A4
export const DEFAULT_A4_FREQ = 440.0
export const MIN_A4_FREQ = 420
export const MAX_A4_FREQ = 460

/** How close a note has to come to be in tune, in cents either side. */
export const IN_TUNE_CENTS = 3
/**
 * How far it can then drift and still be in tune. A plucked string wavers by a
 * cent or so, and with one edge the panel would flicker on it.
 */
export const STAYS_IN_TUNE_CENTS = 5

/** Cents at the far edges of the meter, so the scale labels stay honest. */
export const METER_RANGE_CENTS = 50

export type TuningStatus = "flat" | "sharp" | "in-tune"

/**
 * Half-width of the in-tune window as it stands, in cents. The meter draws its
 * zone from this too: when the two drifted apart, the needle could sit inside
 * the lit zone while the panel read "sharp".
 *
 * @param current the status on the panel, if the note is already there
 */
export const inTuneWindow = (current: TuningStatus | null = null): number =>
  current === "in-tune" ? STAYS_IN_TUNE_CENTS : IN_TUNE_CENTS

export const tuningStatusOf = (cents: number, current: TuningStatus | null = null): TuningStatus =>
  Math.abs(cents) <= inTuneWindow(current) ? "in-tune" : cents < 0 ? "flat" : "sharp"

export interface NoteInfo {
  note: string
  noteName: string
  octave: number
  frequency: number // The detected/input frequency
  exactFrequency: number // The nominal frequency of the note (e.g., 440Hz for A4)
  cents: number
  tuningStatus: TuningStatus
}

// Find the closest note to a given frequency
export const findClosestNote = (frequency: number, referenceFreq: number, useFlats: boolean): NoteInfo => {
  // A4 is 440Hz, which is 69 semitones above C0 (scientific pitch notation)
  // Calculate how many semitones away from A4 this frequency is
  const semitoneFromA4 = 12 * Math.log2(frequency / referenceFreq)

  // Round to the nearest semitone
  const roundedSemitone = Math.round(semitoneFromA4)

  // Calculate the MIDI note number (A4 = 69)
  const midiNote = 69 + roundedSemitone

  // Calculate the octave (C4 is the 4th octave)
  // MIDI note 60 is C4, so we calculate octave based on that
  const octave = Math.floor((midiNote - 12) / 12)

  // Calculate the note index within the octave (0 = C, 1 = C#/Db, etc.)
  const positiveMod = (n: number, m: number) => ((n % m) + m) % m
  const noteIndex = positiveMod(midiNote - 12, 12)
  if (noteIndex < 0 || noteIndex >= 12 || !Number.isFinite(noteIndex)) {
    return {
      note: "?",
      noteName: "?",
      octave: 0,
      frequency,
      exactFrequency: frequency, // Fallback to detected frequency
      cents: 0,
      tuningStatus: "in-tune",
    }
  }

  // Get the note name based on preference (sharp or flat)
  const noteName = useFlats ? NOTES_FLAT[noteIndex] : NOTES_SHARP[noteIndex]

  // Calculate the exact frequency of the closest note
  const exactFrequency = referenceFreq * Math.pow(2, roundedSemitone / 12)

  // Calculate cents (how far from the closest note)
  const cents = Math.round(1200 * Math.log2(frequency / exactFrequency))

  return {
    note: `${noteName}${octave}`,
    noteName,
    octave,
    frequency,
    exactFrequency,
    cents,
    tuningStatus: tuningStatusOf(cents),
  }
}


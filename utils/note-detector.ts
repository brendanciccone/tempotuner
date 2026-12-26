import { findTarget, type InstrumentId } from "@/utils/instruments"
import { tuningStatusOf, type NoteInfo, type TuningStatus } from "@/utils/note-utils"
import {
  getMedianFrequency,
  isFrequencyConsistent,
  correctOctaveError,
  centsFromFrequencies,
  FREQUENCY_BUFFER_SIZE,
} from "@/utils/audio-processing"

export interface NoteDetectionResult {
  note: string
  noteName: string
  octave: number
  frequency: number
  smoothedFrequency: number
  cents: number
  tuningStatus: TuningStatus
  confidence: number
  isLocked: boolean
}

// EMA alpha bounds — alpha adapts between these based on how far the reading is from the smoothed value
const EMA_ALPHA_SLOW = 0.2 // Fine-tuning same note: very smooth needle
const EMA_ALPHA_FAST = 0.6 // Large change (new note settling): fast response
const EMA_ADAPT_THRESHOLD = 10 // Cents difference that triggers faster alpha
// How far the smoothed pitch has to be from the number on the panel before the
// panel follows it. Rounding alone lets a string that wavers between two flicker.
const PANEL_HOLD_CENTS = 1

// Time-based rejection: reject inconsistent readings for up to this many ms before accepting a new note
const REJECTION_WINDOW_MS = 120

// The first note on an empty panel needs this many readings in a row, each
// within half a semitone of the one before. A string holds its pitch from the
// start; speech slides, and mostly never gets this far.
const FIRST_NOTE_READINGS = 4
const FIRST_NOTE_MAX_DRIFT_CENTS = 50

// A string being plucked: the sound is this many times louder than its quietest
// over the last ATTACK_FRAMES frames. Until ATTACK_MS after the last such frame,
// an octave jump is taken for a new note. Talking and knocks near the microphone
// mostly make smaller rises, or shorter ones.
const ATTACK_RISE = 1.7
const ATTACK_FRAMES = 10
const ATTACK_MS = 200
// Without a pluck an octave jump is far more likely a slip of the detector, but
// not for as long as this: a slide or a singer makes no attack.
const OCTAVE_SLIP_MS = 800
// Unless it is up, and the sound has faded to this share of its loudest since the
// last pluck. That is a string dying away: its first harmonic can go seconds
// before its second, and an acoustic guitar's low E then reads E3 to the end.
const DYING_AWAY = 0.7
// A dying string goes straight from one reading to the other. When the pitch was
// lost or somewhere else for longer than this in between, it was moved: a slide.
const BROKE_OFF_MS = 120
// When the sound drops out for a moment, it comes back like a pluck. A string that
// has read an octave off for this long comes back no louder than it was over the
// last LEVELS_KEPT frames, and a new pluck is louder.
const KNOWN_SLIP_MS = 400
const LEVELS_KEPT = 30

/**
 * NoteDetector class handles pitch-to-note conversion with smoothing
 *
 * Pipeline (order matters):
 * 1. Octave slips put right against recent history, unless a new note was just played
 * 2. Reject inconsistent readings (time-windowed, not frame-counted)
 * 3. Median filter for outlier rejection
 * 4. Note detection from median (NOT from EMA — so EMA doesn't delay note switching)
 * 5. Note hysteresis to prevent note-name flickering
 * 6. Cents computed against the LOCKED note's exact frequency (not the detected note)
 * 7. Adaptive EMA for a smooth needle, and the panel held still between real moves
 * 8. In tune or not, with a wider window to stay in tune than to get there
 */
export class NoteDetector {
  private frequencyBuffer: number[] = []
  private readonly bufferSize: number
  private lastValidNoteInfo: NoteInfo | null = null
  private noteHoldCounter: number = 0
  private readonly noteHoldThreshold: number = 3

  // EMA state, against the note on the panel
  private smoothedCents: number = 0

  // What the panel says, null until it has said something about this note
  private shownCents: number | null = null
  private shownFrequency: number = 0
  private tuningStatus: TuningStatus | null = null

  // Time-based rejection instead of frame-counting
  private firstRejectionTime: number = 0
  private isRejecting: boolean = false

  // Telling a new note an octave away from a slip of the detector
  private recentLevels: number[] = []
  private loudest: number = 0
  private attackTime: number = -Infinity
  private octaveSlip: { time: number; brokeOff: boolean } | null = null
  private lastOnNote: number = -Infinity

  constructor(bufferSize = FREQUENCY_BUFFER_SIZE) {
    this.bufferSize = bufferSize
  }

  /**
   * Compute adaptive EMA alpha — faster response for large changes, smoother for small ones.
   * This gives you fast note settling AND stable needle display in a single parameter.
   */
  private adaptiveAlpha(rawValue: number, smoothedValue: number): number {
    const diff = Math.abs(rawValue - smoothedValue)
    if (diff > EMA_ADAPT_THRESHOLD) return EMA_ALPHA_FAST
    // Linear interpolation between slow and fast based on how far off we are
    const t = diff / EMA_ADAPT_THRESHOLD
    return EMA_ALPHA_SLOW + t * (EMA_ALPHA_FAST - EMA_ALPHA_SLOW)
  }

  /** Takes the level of every frame, pitched or not, to notice a string being plucked. */
  hear(level: number): void {
    const isKnownSlip = this.octaveSlip !== null && Date.now() - this.octaveSlip.time > KNOWN_SLIP_MS
    const isComingBack = isKnownSlip && level <= Math.max(...this.recentLevels)
    const isAttack = !isComingBack && level > ATTACK_RISE * Math.min(...this.recentLevels.slice(-ATTACK_FRAMES))
    if (isAttack) this.attackTime = Date.now()
    this.loudest = isAttack ? level : Math.max(this.loudest, level)
    this.recentLevels.push(level)
    if (this.recentLevels.length > LEVELS_KEPT) this.recentLevels.shift()
  }

  /** Puts right a reading an octave off the note on the panel, if it is a slip. */
  private correctOctaveSlip(frequency: number, now: number): number {
    const corrected = correctOctaveError(frequency, this.frequencyBuffer)
    const brokeOff = now - this.lastOnNote > BROKE_OFF_MS
    if (isFrequencyConsistent(corrected, this.frequencyBuffer)) this.lastOnNote = now

    if (corrected === frequency) {
      this.octaveSlip = null
      return frequency
    }

    const level = this.recentLevels[this.recentLevels.length - 1] ?? 0
    this.octaveSlip ??= { time: now, brokeOff }
    const isDyingAway = frequency > corrected && !this.octaveSlip.brokeOff && level < DYING_AWAY * this.loudest
    const hasLasted = now - this.octaveSlip.time >= OCTAVE_SLIP_MS && !isDyingAway
    return now - this.attackTime < ATTACK_MS || hasLasted ? frequency : corrected
  }

  detectNote(
    frequency: number,
    referenceFreq: number,
    useFlats: boolean,
    instrument: InstrumentId = "any",
  ): NoteDetectionResult | null {
    if (frequency <= 0) return null

    const now = Date.now()

    const correctedFrequency = this.correctOctaveSlip(frequency, now)

    // Check consistency with recent readings
    const isConsistent = isFrequencyConsistent(correctedFrequency, this.frequencyBuffer)

    if (!isConsistent && this.frequencyBuffer.length >= 3) {
      if (!this.isRejecting) {
        // Start rejection window
        this.isRejecting = true
        this.firstRejectionTime = now
      }

      if (now - this.firstRejectionTime < REJECTION_WINDOW_MS) {
        // Still within rejection window — return locked values if available
        if (this.lastValidNoteInfo) {
          return this.buildResult(this.lastValidNoteInfo, this.smoothedFrequency(this.lastValidNoteInfo))
        }
        return null
      }

      // Rejection window expired — accept as genuine note change
      this.frequencyBuffer = []
      this.lastValidNoteInfo = null
      this.noteHoldCounter = 0
      this.isRejecting = false
      this.octaveSlip = null
    } else {
      this.isRejecting = false
    }

    // Still waiting for a first note, and the pitch moved: start again from here.
    const previous = this.frequencyBuffer[this.frequencyBuffer.length - 1]
    if (
      this.lastValidNoteInfo === null &&
      previous !== undefined &&
      Math.abs(centsFromFrequencies(correctedFrequency, previous)) > FIRST_NOTE_MAX_DRIFT_CENTS
    ) {
      this.frequencyBuffer = []
      this.noteHoldCounter = 0
    }

    // Add to buffer
    this.frequencyBuffer.push(correctedFrequency)
    if (this.frequencyBuffer.length > this.bufferSize) {
      this.frequencyBuffer.shift()
    }

    // Median frequency for note detection (NOT EMA — EMA would delay note switching)
    const medianFrequency = getMedianFrequency(this.frequencyBuffer)

    // Determine the note from median frequency
    const noteInfo = findTarget(medianFrequency, referenceFreq, useFlats, instrument, this.lastValidNoteInfo?.note)

    // --- Note hysteresis ---
    // The same pitch by its other name is no new note: the flats were just turned on.
    const isSameNote =
      this.lastValidNoteInfo?.note === noteInfo.note || this.lastValidNoteInfo?.exactFrequency === noteInfo.exactFrequency

    if (this.lastValidNoteInfo === null) {
      // Initial state: require consistent readings before displaying
      this.noteHoldCounter++
      if (this.noteHoldCounter >= FIRST_NOTE_READINGS) {
        this.settleOn(noteInfo, medianFrequency)
      } else {
        return null
      }
    } else if (!isSameNote) {
      // Different note — apply hysteresis
      this.noteHoldCounter++
      if (this.noteHoldCounter >= this.noteHoldThreshold) {
        this.settleOn(noteInfo, medianFrequency)
      } else {
        // Still locked on old note — compute cents against LOCKED note's exact frequency
        return this.buildResult(this.lastValidNoteInfo, medianFrequency)
      }
    } else {
      // Same note — reset counter, update stored info
      this.noteHoldCounter = 0
      // A new A4 reference moves the note, not the string: the cents change at once, the Hz do not.
      this.smoothedCents += centsFromFrequencies(this.lastValidNoteInfo.exactFrequency, noteInfo.exactFrequency)
      this.lastValidNoteInfo = noteInfo
    }

    return this.buildResult(noteInfo, medianFrequency)
  }

  /** Put a new note on the panel, with no pull from the one before it. */
  private settleOn(noteInfo: NoteInfo, medianFrequency: number): void {
    this.lastValidNoteInfo = noteInfo
    this.noteHoldCounter = 0
    this.smoothedCents = centsFromFrequencies(medianFrequency, noteInfo.exactFrequency)
    this.shownCents = null
    this.tuningStatus = null
  }

  private smoothedFrequency(lockedNote: NoteInfo): number {
    return lockedNote.exactFrequency * 2 ** (this.smoothedCents / 1200)
  }

  /**
   * Build a result for the locked note, computing cents from the current median
   * frequency against the locked note's exact frequency (not the detected note).
   */
  private buildResult(lockedNote: NoteInfo, currentMedian: number): NoteDetectionResult {
    const rawCents = centsFromFrequencies(currentMedian, lockedNote.exactFrequency)
    this.smoothedCents += this.adaptiveAlpha(rawCents, this.smoothedCents) * (rawCents - this.smoothedCents)

    if (this.shownCents === null || Math.abs(this.smoothedCents - this.shownCents) > PANEL_HOLD_CENTS) {
      this.shownCents = Math.round(this.smoothedCents)
      this.shownFrequency = Math.round(this.smoothedFrequency(lockedNote) * 10) / 10
    }
    this.tuningStatus = tuningStatusOf(this.shownCents, this.tuningStatus)

    return {
      ...lockedNote,
      frequency: currentMedian,
      cents: this.shownCents,
      tuningStatus: this.tuningStatus,
      smoothedFrequency: this.shownFrequency,
      confidence: this.frequencyBuffer.length / this.bufferSize,
      isLocked: true,
    }
  }

  /** Forgets the note, but not how loud the room is: the next note's attack is measured against that. */
  reset(): void {
    this.frequencyBuffer = []
    this.lastValidNoteInfo = null
    this.noteHoldCounter = 0
    this.smoothedCents = 0
    this.shownCents = null
    this.tuningStatus = null
    this.isRejecting = false
    this.firstRejectionTime = 0
    this.octaveSlip = null
  }

  getBufferFillRatio(): number {
    return this.frequencyBuffer.length / this.bufferSize
  }
}

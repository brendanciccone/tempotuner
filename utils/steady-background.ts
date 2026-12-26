/** How long a tone has to stay the same before it counts as background, in ms. */
export const BACKGROUND_AFTER_MS = 8000

/**
 * The same, for a tone the room has been without. Hum is there all along, so
 * this one started since, and is most likely a note someone is holding. A fridge
 * that switches itself on is still learned in the end. The room's quiet moments
 * are forgotten after as long, so playing over new hum does not keep it new.
 */
export const STARTED_BACKGROUND_AFTER_MS = 60000

/**
 * How long the room has to stay quiet for it to count, in ms. A microphone that
 * drops out for a moment, or fades in, is not a quiet room.
 */
const QUIET_FOR_MS = 1000

/** Below this RMS (-100 dBFS) the microphone is muted or cut off. No live one is so quiet. */
const NO_SIGNAL_LEVEL = 1e-5

/**
 * Tones louder than this RMS (about -45 dBFS) are never background, however
 * long they last: a held note on a wind, bowed or keyboard instrument near the
 * microphone is louder.
 */
export const BACKGROUND_MAX_LEVEL = 0.0056

/** How far the level may drift, either way, and still count as steady (3 dB). */
const STEADY_RATIO = 1.41

/** How far above the background, or the room at its quietest, a tone has to be to be a note (5 dB). */
const NOTE_OVER_BACKGROUND = 1.8

/** How far the pitch may stray and still be the same tone. Hum in noise reads within about 15 cents. */
const SAME_TONE_CENTS = 25

/** Frames in a row at another pitch before the tone has changed. Noise misplaces one now and then. */
const FRAMES_TO_MOVE = 3

const isSameTone = (a: number, b: number): boolean => Math.abs(1200 * Math.log2(a / b)) <= SAME_TONE_CENTS

/**
 * Tells a quiet, unchanging tone (mains hum, a fan, a fridge) from a note.
 *
 * Hum has a clear pitch, so pitch detection alone would show it as a note for
 * as long as the room hums. What gives it away is that neither its level nor
 * its pitch ever moves, and that the room is never quieter: a played note fades,
 * stops or gives way to the next, and starts out of something quieter.
 */
export class SteadyBackground {
  private steadyLevel = 0
  private steadyPitch = 0
  private steadySince = 0
  /** Whether the steady tone started while listening, rather than being there all along. */
  private hasStarted = false
  private movedFrames = 0
  /** The loudest frame of the second now being heard, and of each one in the last minute. */
  private second: { since: number; level: number } | null = null
  private pastSeconds: { since: number; level: number }[] = []
  private backgroundLevel = 0
  private backgroundPitch = 0

  /**
   * Whether a frame is background rather than a note. Call it for every frame,
   * with a frequency of 0 for one that has no pitch.
   */
  absorbs(level: number, frequency: number, now: number = Date.now()): boolean {
    if (level < NO_SIGNAL_LEVEL) {
      this.pause()
      return false
    }
    const quietest = this.quietestLevel(level, now)

    // Noise breaks up the pitch of faint hum now and then, so a frame without
    // one does not restart the clock.
    if (frequency > 0) {
      if (this.steadyPitch === 0) this.steadyPitch = frequency
      this.movedFrames = isSameTone(frequency, this.steadyPitch) ? 0 : this.movedFrames + 1
    }

    if (
      level > this.steadyLevel * STEADY_RATIO ||
      level < this.steadyLevel / STEADY_RATIO ||
      this.movedFrames >= FRAMES_TO_MOVE
    ) {
      this.steadyLevel = level
      this.steadyPitch = frequency
      this.steadySince = now
      this.hasStarted = false
      this.movedFrames = 0
    }

    // Never taken back while the tone lasts: a note is no less one as it fades.
    if (this.isNew(level, quietest)) this.hasStarted = true

    const learnAfter = this.hasStarted ? STARTED_BACKGROUND_AFTER_MS : BACKGROUND_AFTER_MS
    if (frequency > 0 && level < BACKGROUND_MAX_LEVEL && now - this.steadySince >= learnAfter) {
      this.backgroundLevel = level
      this.backgroundPitch = this.steadyPitch
    }

    // The hum stopped, or was a held note that ended.
    if (level < this.backgroundLevel / 2) this.backgroundLevel = 0

    return (
      frequency > 0 &&
      level <= this.backgroundLevel * NOTE_OVER_BACKGROUND &&
      isSameTone(frequency, this.backgroundPitch)
    )
  }

  /** Start timing afresh: time spent not listening says nothing about the room. What was learned stays. */
  pause(): void {
    this.steadyLevel = 0
    this.steadyPitch = 0
    this.second = null
    this.pastSeconds = []
  }

  /** The level of the quietest second in the last minute, or Infinity before the first is over. */
  private quietestLevel(level: number, now: number): number {
    if (this.second && now - this.second.since >= QUIET_FOR_MS) {
      this.pastSeconds.push(this.second)
      this.second = null
      this.pastSeconds = this.pastSeconds.filter(({ since }) => now - since < STARTED_BACKGROUND_AFTER_MS)
    }
    this.second ??= { since: now, level }
    this.second.level = Math.max(this.second.level, level)
    return Math.min(...this.pastSeconds.map((second) => second.level))
  }

  /**
   * Whether the steady tone started while listening. Hum that is already known
   * gives it away: another pitch is new, the same one is hum turned up.
   */
  private isNew(level: number, quietest: number): boolean {
    if (this.backgroundLevel === 0) return level > quietest * NOTE_OVER_BACKGROUND
    return this.steadyPitch > 0 && !isSameTone(this.steadyPitch, this.backgroundPitch)
  }
}

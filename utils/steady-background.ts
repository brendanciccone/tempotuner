/** How long a tone has to stay the same before it counts as background, in ms. */
export const BACKGROUND_AFTER_MS = 8000

/**
 * Tones louder than this RMS (about -45 dBFS) are never background, however
 * long they last: a held note on a wind, bowed or keyboard instrument near the
 * microphone is louder.
 */
export const BACKGROUND_MAX_LEVEL = 0.0056

/** How far the level may drift, either way, and still count as steady (3 dB). */
const STEADY_RATIO = 1.41

/** How far above a learned background a tone has to be to be a note (5 dB). */
const NOTE_OVER_BACKGROUND = 1.8

/** How far the pitch may stray and still be the same tone. Hum in noise reads within about 15 cents. */
const SAME_TONE_CENTS = 25

/** Frames in a row at another pitch before the tone has changed. Noise misplaces one now and then. */
const FRAMES_TO_MOVE = 3

/**
 * Whether two readings can be the same tone. Faint hum is sometimes read at a
 * multiple or a fraction of its pitch, so those count as well.
 */
const isSameTone = (a: number, b: number): boolean => {
  const ratio = Math.max(a, b) / Math.min(a, b)
  const multiple = Math.min(4, Math.round(ratio))
  return Math.abs(1200 * Math.log2(ratio / multiple)) <= SAME_TONE_CENTS
}

/**
 * Tells a quiet, unchanging tone (mains hum, a fan, a fridge) from a note.
 *
 * Hum has a clear pitch, so pitch detection alone would show it as a note for
 * as long as the room hums. What gives it away is that neither its level nor
 * its pitch ever moves, while a played note fades, stops or gives way to the next.
 */
export class SteadyBackground {
  private steadyLevel = 0
  private steadyPitch = 0
  private steadySince = 0
  private movedFrames = 0
  private backgroundLevel = 0
  private backgroundPitch = 0

  /**
   * Whether a frame is background rather than a note. Call it for every frame,
   * with a frequency of 0 for one that has no pitch.
   */
  absorbs(level: number, frequency: number, now: number = Date.now()): boolean {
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
      this.movedFrames = 0
    } else if (frequency > 0 && level < BACKGROUND_MAX_LEVEL && now - this.steadySince >= BACKGROUND_AFTER_MS) {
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

  /** Start timing afresh: time spent not listening says nothing about a tone. What was learned stays. */
  pause(): void {
    this.steadyLevel = 0
    this.steadyPitch = 0
  }
}

/** How long a tone has to sit at one level before it counts as background, in ms. */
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

/**
 * Tells a quiet, unchanging tone (mains hum, a fan, a fridge) from a note.
 *
 * Hum has a clear pitch, so pitch detection alone would show it as a note for
 * as long as the room hums. What gives it away is that its level never moves,
 * while a played note fades or stops.
 */
export class SteadyBackground {
  private steadyLevel = 0
  private steadySince = 0
  private backgroundLevel = 0

  /** Whether a pitched frame is background rather than a note. Call it for every frame. */
  absorbs(level: number, isPitched: boolean, now: number = Date.now()): boolean {
    // Noise breaks up the pitch of faint hum now and then, so a frame without
    // one does not restart the clock; only a change of level does.
    if (level > this.steadyLevel * STEADY_RATIO || level < this.steadyLevel / STEADY_RATIO) {
      this.steadyLevel = level
      this.steadySince = now
    } else if (isPitched && level < BACKGROUND_MAX_LEVEL && now - this.steadySince >= BACKGROUND_AFTER_MS) {
      this.backgroundLevel = level
    }

    // The hum stopped, or was a held note that ended.
    if (level < this.backgroundLevel / 2) this.backgroundLevel = 0

    return level <= this.backgroundLevel * NOTE_OVER_BACKGROUND
  }
}

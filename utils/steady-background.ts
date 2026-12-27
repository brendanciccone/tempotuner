/** How long a tone has to be heard before it can be background, in ms. */
export const BACKGROUND_AFTER_MS = 8000

/** How far back the room is judged, in ms. A tone held for longer than this ends up as background. */
export const MEMORY_MS = 60000

/**
 * Tones louder than this RMS (about -45 dBFS) are never background, however
 * long they last: a held note on a wind, bowed or keyboard instrument near the
 * microphone is louder.
 */
export const BACKGROUND_MAX_LEVEL = 0.0056

/** Below this RMS (-100 dBFS) the microphone is muted or cut off. No live one is so quiet. */
const NO_SIGNAL_LEVEL = 1e-5

/** A microphone that has just started may still be fading in, which is not a quiet room. */
const SETTLE_MS = 1000

/** The shortest quiet that counts, in ms: a breath between two notes does, a dropout does not. */
const QUIET_MOMENT_MS = 250

/** How far above its quietest moment the room itself gets (3 dB). */
const ROOM_RATIO = 1.41

/** How far above the hum a tone at the hum's own pitch has to be to be a note (5 dB). */
const NOTE_RATIO = 1.8

/**
 * How far apart two readings of one tone can be: a fan wanders, and noise shifts
 * faint hum a little. Mains hum is 35 cents or more from the nearest note, so a
 * bass G over 100 Hz hum and a low B over 60 Hz hum are still notes.
 */
const SAME_TONE_CENTS = 30

/** The longest a frame can stand for, in ms, however long ago the last one was. */
const MAX_FRAME_MS = 100

interface Frame {
  at: number
  duration: number
  level: number
  /** The loudest it was in the QUIET_MOMENT_MS up to here. */
  momentLevel: number
  frequency: number
}

const isSameTone = (a: number, b: number): boolean =>
  a > 0 && b > 0 && Math.abs(1200 * Math.log2(a / b)) <= SAME_TONE_CENTS

const totalDuration = (frames: Frame[]): number => frames.reduce((sum, { duration }) => sum + duration, 0)

const quietestMoment = (frames: Frame[]): number =>
  frames.reduce((least, { momentLevel }) => Math.min(least, momentLevel), Infinity)

/**
 * Tells a quiet, unchanging tone (mains hum, a fan, a fridge) from a note.
 *
 * Hum has a clear pitch, so pitch detection alone would show it as a note for
 * as long as the room hums. What gives it away is that the room is never
 * without it. So the quietest moments of the last minute tell what the room
 * sounds like, and a pitch that most of them share is hum. A note stands out
 * from the room, or gives way to a breath, the next note or silence.
 */
export class SteadyBackground {
  private frames: Frame[] = []
  private listeningSince: number | null = null

  /**
   * Whether a frame is background rather than a note. Call it for every frame,
   * with a frequency of 0 for one that has no pitch.
   */
  absorbs(level: number, frequency: number, now: number = performance.now()): boolean {
    if (level < NO_SIGNAL_LEVEL) {
      // A cut-off microphone, or a noise gate between two notes.
      this.frames = []
      this.pause()
      return false
    }
    this.remember(level, frequency, now)
    if (frequency <= 0 || level >= BACKGROUND_MAX_LEVEL) return false

    const quietest = quietestMoment(this.frames)
    const room = this.frames.filter((frame) => frame.level <= quietest * ROOM_RATIO)
    const heard = totalDuration(room.filter((frame) => isSameTone(frame.frequency, frequency)))
    if (heard < BACKGROUND_AFTER_MS || heard <= totalDuration(room) / 2) return false

    // The pitch is hum, but a note can share it. Hum may also get louder, as when
    // the microphone moves nearer, so only the last few seconds set its level. A
    // soft note held at the hum's own pitch for longer sounds just the same.
    const lately = this.frames.filter(({ at }) => now - at <= BACKGROUND_AFTER_MS)
    return level <= quietestMoment(lately) * NOTE_RATIO
  }

  /** Call it when listening stops. What was heard is kept until it is too old. */
  pause(): void {
    this.listeningSince = null
  }

  private remember(level: number, frequency: number, now: number): void {
    this.listeningSince ??= now
    this.frames = this.frames.filter(({ at }) => now - at <= MEMORY_MS)
    if (now - this.listeningSince < SETTLE_MS) return

    const moment = this.frames.filter(({ at }) => now - at < QUIET_MOMENT_MS)
    const last = this.frames[this.frames.length - 1]
    this.frames.push({
      at: now,
      duration: last ? Math.min(now - last.at, MAX_FRAME_MS) : 0,
      level,
      momentLevel: Math.max(level, ...moment.map((frame) => frame.level)),
      frequency,
    })
  }
}

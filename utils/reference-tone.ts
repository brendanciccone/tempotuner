import { resumeAudioContext } from "@/utils/audio-context"

const LEVEL = 0.35
// Long enough not to click, short enough to feel like a key.
const ATTACK_S = 0.02
const RELEASE_S = 0.06

/** Let the release fade before the context is parked. */
const PARK_AFTER_MS = 200

/** Firefox reports a park twice, and only after the promise has settled. */
const PARK_SETTLES_MS = 50

/**
 * A sound output can take seconds to open, a sleeping Bluetooth speaker for
 * one. The key stays down that long, and the tone starts when the output does.
 */
const START_TIMEOUT_MS = 5000

/**
 * A phone speaker plays next to nothing under about 300Hz, so a pure low E
 * would be silent. The ear hears the note from its harmonics, so each tone
 * carries them up to here.
 */
const HARMONICS_UP_TO_HZ = 2000
const MAX_HARMONICS = 48

const toneWave = (context: AudioContext, frequency: number): PeriodicWave => {
  const count = Math.min(MAX_HARMONICS, Math.max(3, Math.floor(HARMONICS_UP_TO_HZ / frequency)))
  const sines = new Float32Array(count + 1)
  for (let harmonic = 1; harmonic <= count; harmonic++) sines[harmonic] = 1 / harmonic
  return context.createPeriodicWave(new Float32Array(count + 1), sines)
}

/** A steady tone to tune to by ear. */
export class ReferenceTone {
  private context: AudioContext | null = null
  private voice: { oscillator: OscillatorNode; gain: GainNode; startTime: number } | null = null
  private parkTimer: number | undefined
  /** Our own suspend() calls whose state changes may still be on their way. */
  private parksUnderWay = 0
  private readonly onStopped: () => void

  /** @param onStopped told when the tone ends for any reason but stop(): blocked audio, a phone call */
  constructor(onStopped: () => void) {
    this.onStopped = onStopped
  }

  /**
   * Start a tone, in place of any other. Call it from a click handler, where
   * browsers allow audio to begin. Throws if there is no audio output.
   */
  start(frequency: number): void {
    window.clearTimeout(this.parkTimer)
    this.release()
    const context = (this.context ??= this.createContext())

    const oscillator = context.createOscillator()
    oscillator.setPeriodicWave(toneWave(context, frequency))
    oscillator.frequency.value = frequency
    const gain = context.createGain()
    const startTime = context.currentTime
    gain.gain.setValueAtTime(0, startTime)
    gain.gain.linearRampToValueAtTime(LEVEL, startTime + ATTACK_S)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.onended = () => gain.disconnect()
    oscillator.start()

    const voice = { oscillator, gain, startTime }
    this.voice = voice
    // Called even on a running context: a park from the last stop may still be
    // on its way, and resume() queues behind it.
    void resumeAudioContext(context, START_TIMEOUT_MS).then((isRunning) => {
      if (!isRunning && this.voice === voice) this.end()
    })
  }

  /** Move the sounding tone, when the A4 reference changes under it. */
  setFrequency(frequency: number): void {
    if (!this.voice || !this.context) return
    this.voice.oscillator.frequency.setTargetAtTime(frequency, this.context.currentTime, 0.01)
  }

  stop(): void {
    this.release()
    // A running context keeps the audio device open, which costs battery.
    window.clearTimeout(this.parkTimer)
    this.parkTimer = window.setTimeout(() => void this.park(), PARK_AFTER_MS)
  }

  close(): void {
    window.clearTimeout(this.parkTimer)
    this.voice = null
    const context = this.context
    this.context = null
    context?.close().catch(() => {})
  }

  private createContext(): AudioContext {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext
    const context = new AudioContextClass()
    let hasRun = false
    context.onstatechange = () => {
      if (context.state === "running") {
        hasRun = true
        return
      }
      // Our own park can land after the next tone has started, and that one
      // goes on. It only ever reads "suspended", so a phone call still counts.
      const isOwnPark = this.parksUnderWay > 0 && context.state === "suspended"
      // Interrupted by the system. A tone that came back by itself after a
      // phone call would startle, so it ends here.
      if (hasRun && !isOwnPark && this.voice && this.context === context) this.end()
    }
    return context
  }

  private async park(): Promise<void> {
    this.parksUnderWay++
    await this.context?.suspend().catch(() => {})
    window.setTimeout(() => this.parksUnderWay--, PARK_SETTLES_MS)
  }

  private end(): void {
    this.stop()
    this.onStopped()
  }

  private release(): void {
    if (!this.voice || !this.context) return
    const { oscillator, gain, startTime } = this.voice
    this.voice = null
    const now = this.context.currentTime
    // Worked out, not read from gain.gain.value: until the clock has moved that
    // is 1, the node's default, and a tone let go so early came out as a burst.
    const level = LEVEL * Math.min(1, (now - startTime) / ATTACK_S)
    gain.gain.cancelScheduledValues(now)
    gain.gain.setValueAtTime(level, now)
    gain.gain.linearRampToValueAtTime(0, now + RELEASE_S)
    oscillator.stop(now + RELEASE_S)
  }
}

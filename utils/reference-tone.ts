import { resumeAudioContext } from "@/utils/audio-context"

const LEVEL = 0.35
// Long enough not to click, short enough to feel like a key.
const ATTACK_S = 0.02
const RELEASE_S = 0.06

/** Let the release fade before the context is parked. */
const PARK_AFTER_MS = 200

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
  private voice: { oscillator: OscillatorNode; gain: GainNode } | null = null
  private parkTimer: number | undefined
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
    gain.gain.setValueAtTime(0, context.currentTime)
    gain.gain.linearRampToValueAtTime(LEVEL, context.currentTime + ATTACK_S)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.onended = () => gain.disconnect()
    oscillator.start()

    const voice = { oscillator, gain }
    this.voice = voice
    // Called even on a running context: a park from the last stop may still be
    // on its way, and resume() queues behind it.
    void resumeAudioContext(context).then((isRunning) => {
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
    this.parkTimer = window.setTimeout(() => {
      this.context?.suspend().catch(() => {})
    }, PARK_AFTER_MS)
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
      if (context.state === "running") hasRun = true
      // Interrupted by the system. A tone that came back by itself after a
      // phone call would startle, so it ends here.
      else if (hasRun && this.voice && this.context === context) this.end()
    }
    return context
  }

  private end(): void {
    this.stop()
    this.onStopped()
  }

  private release(): void {
    if (!this.voice || !this.context) return
    const { oscillator, gain } = this.voice
    this.voice = null
    const now = this.context.currentTime
    gain.gain.cancelScheduledValues(now)
    gain.gain.setValueAtTime(gain.gain.value, now)
    gain.gain.linearRampToValueAtTime(0, now + RELEASE_S)
    oscillator.stop(now + RELEASE_S)
  }
}

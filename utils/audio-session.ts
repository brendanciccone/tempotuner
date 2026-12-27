// Audio Session API (Safari 16.4+), not yet in TypeScript's DOM typings.
// https://developer.mozilla.org/docs/Web/API/AudioSession
type AudioSessionType = "auto" | "playback" | "transient" | "transient-solo" | "ambient" | "play-and-record"
declare global {
  interface Navigator {
    audioSession?: { type: AudioSessionType }
  }
}

/**
 * Safari maps Web Audio to the system's "ambient" category, which the iPhone's
 * ring/silent switch mutes — so with the phone on silent the metronome ran
 * with no sound at all. Declaring "playback" while something plays is how a
 * page tells WebKit this is media rather than an incidental sound effect. Like
 * any media app, that pauses other audio on the device meanwhile; go back to
 * "auto" on stop. Other browsers lack the API and are unaffected.
 *
 * Never ask for "playback" while the microphone is in use: it ends the capture.
 * "auto" already ignores the switch then.
 */
export const setAudioSessionType = (type: AudioSessionType): void => {
  if (typeof navigator === "undefined" || !navigator.audioSession) return
  navigator.audioSession.type = type
}

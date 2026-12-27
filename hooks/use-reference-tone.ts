import { useCallback, useEffect, useRef, useState } from "react"
import { setAudioSessionType } from "@/utils/audio-session"
import { stringFrequency, type StringNote } from "@/utils/instruments"
import { ReferenceTone } from "@/utils/reference-tone"

const TONE_FAILED_MESSAGE = "Couldn't play the tone. Check your sound output, then press the key again."

interface ReferenceToneState {
  /** The note sounding now, such as "E2". */
  playingNote: string | null
  toneError: string | null
  /** Start a string's tone, or stop it if it is the one sounding. */
  toggleTone: (string: StringNote, isMicrophoneLive: boolean) => void
  stopTone: () => void
}

export function useReferenceTone(referenceFreq: number): ReferenceToneState {
  const [playing, setPlaying] = useState<StringNote | null>(null)
  const [toneError, setToneError] = useState<string | null>(null)
  const toneRef = useRef<ReferenceTone | null>(null)

  const stopTone = useCallback(() => {
    toneRef.current?.stop()
    setPlaying(null)
    setAudioSessionType("auto")
  }, [])

  const toggleTone = (string: StringNote, isMicrophoneLive: boolean) => {
    if (playing?.note === string.note) {
      stopTone()
      return
    }
    setToneError(null)
    // On an iPhone set to silent the tone needs this, unless the microphone is
    // in use, when it would end the capture and is not needed.
    if (!isMicrophoneLive) setAudioSessionType("playback")
    try {
      toneRef.current ??= new ReferenceTone(() => {
        setPlaying(null)
        setAudioSessionType("auto")
        setToneError(TONE_FAILED_MESSAGE)
      })
      toneRef.current.start(stringFrequency(string, referenceFreq))
      setPlaying(string)
    } catch (err) {
      console.error("Reference tone failed to start:", err)
      stopTone()
      setToneError(TONE_FAILED_MESSAGE)
    }
  }

  // The A4 reference can change while a tone sounds, and the tone follows.
  useEffect(() => {
    if (playing) toneRef.current?.setFrequency(stringFrequency(playing, referenceFreq))
  }, [playing, referenceFreq])

  useEffect(
    () => () => {
      toneRef.current?.close()
      toneRef.current = null
      setAudioSessionType("auto")
    },
    [],
  )

  return { playingNote: playing?.note ?? null, toneError, toggleTone, stopTone }
}

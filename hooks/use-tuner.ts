import { useState, useEffect, useRef, useCallback } from "react"
import { AudioAnalyzer } from "@/utils/audio-analyzer"
import { NoteDetector } from "@/utils/note-detector"
import { getRMS, MAX_FREQUENCY, PITCH_SEARCH_FLOOR } from "@/utils/audio-processing"
import { DEFAULT_A4_FREQ, MAX_A4_FREQ, MIN_A4_FREQ } from "@/utils/note-utils"
import { SteadyBackground } from "@/utils/steady-background"

// Timing constants
const SIGNAL_HOLD_TIME = 600 // ms to hold display after signal drops (longer hold feels less jumpy)
const ANALYSIS_INTERVAL = 35 // ms between analyses (~28 fps, feeds EMA smoother more frequently)

export interface TunerState {
  currentFrequency: number | null
  displayFrequency: number | null
  currentNote: string | null
  currentNoteWithoutOctave: string | null
  currentOctave: number | null
  tuningStatus: "flat" | "sharp" | "in-tune" | null
  cents: number
  signalDetected: boolean
  error: string | null
  useFlats: boolean
  showOctave: boolean
  referenceFreq: number
  isNoteLocked: boolean
  /** True when the AudioContext is suspended and needs a user-gesture resume. */
  needsUserGesture: boolean
  /** True while initial mic permission request is in flight. */
  isInitializing: boolean
}

export interface TunerActions {
  toggleNotation: () => void
  toggleOctaveDisplay: () => void
  adjustReferenceFreq: (increment: number) => void
  resetReferenceFreq: () => void
  /** Resume a suspended AudioContext (call from a click handler). */
  startWithGesture: () => Promise<void>
  /** Retry initialisation after a permission error or other failure. */
  retry: () => Promise<void>
}

/**
 * useTuner hook - Main tuner logic
 *
 * Architecture:
 * 1. AudioAnalyzer handles microphone input and pitch detection (YIN algorithm)
 * 2. NoteDetector handles pitch-to-note conversion with median filtering + EMA
 * 3. This hook manages state, the analysis loop, and gesture/retry flows
 */
export function useTuner(): [TunerState, TunerActions] {
  // Display state
  const [currentFrequency, setCurrentFrequency] = useState<number | null>(null)
  const [displayFrequency, setDisplayFrequency] = useState<number | null>(null)
  const [currentNote, setCurrentNote] = useState<string | null>(null)
  const [currentNoteWithoutOctave, setCurrentNoteWithoutOctave] = useState<string | null>(null)
  const [currentOctave, setCurrentOctave] = useState<number | null>(null)
  const [tuningStatus, setTuningStatus] = useState<"flat" | "sharp" | "in-tune" | null>(null)
  const [cents, setCents] = useState<number>(0)
  const [signalDetected, setSignalDetected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isNoteLocked, setIsNoteLocked] = useState(false)
  const [needsUserGesture, setNeedsUserGesture] = useState(false)
  const [isInitializing, setIsInitializing] = useState(true)

  // Settings state
  const [useFlats, setUseFlats] = useState(false)
  const [showOctave, setShowOctave] = useState(false)
  const [referenceFreq, setReferenceFreq] = useState(DEFAULT_A4_FREQ)

  // Refs for audio processing (don't trigger re-renders)
  const audioAnalyzerRef = useRef<AudioAnalyzer | null>(null)
  const noteDetectorRef = useRef<NoteDetector | null>(null)
  const backgroundRef = useRef<SteadyBackground | null>(null)
  const analysisIntervalRef = useRef<number | null>(null)
  const signalHoldTimerRef = useRef<number | null>(null)
  const signalDetectedRef = useRef(false)
  const isUnmountedRef = useRef(false)
  // Bumped by every retry so an earlier one still waiting on close() can tell
  // that a newer click has taken over.
  const retryAttemptRef = useRef(0)
  // The analyzer cleanup still in flight. A retry that finds the analyzer ref
  // already empty waits on this instead, so it never creates a new
  // AudioContext before the old one has closed.
  const pendingCleanupRef = useRef<Promise<void> | null>(null)

  // Keep refs to current settings for use in analysis loop
  const useFlatsRef = useRef(useFlats)
  const referenceFreqRef = useRef(referenceFreq)

  // Sync refs with state
  useEffect(() => {
    useFlatsRef.current = useFlats
  }, [useFlats])

  useEffect(() => {
    referenceFreqRef.current = referenceFreq
  }, [referenceFreq])

  /**
   * Reset display to default state
   */
  const resetDisplay = useCallback(() => {
    setCurrentNote(null)
    setCurrentNoteWithoutOctave(null)
    setCurrentOctave(null)
    setTuningStatus(null)
    setCents(0)
    signalDetectedRef.current = false
    setSignalDetected(false)
    setCurrentFrequency(null)
    setDisplayFrequency(null)
    setIsNoteLocked(false)

    if (noteDetectorRef.current) {
      noteDetectorRef.current.reset()
    }
  }, [])

  /**
   * Main analysis function - called on each frame
   */
  const analyzeAudio = useCallback(() => {
    if (!audioAnalyzerRef.current || !noteDetectorRef.current) return

    const buffer = audioAnalyzerRef.current.getAudioData()
    if (!buffer) return

    const frequency = audioAnalyzerRef.current.detectPitch(buffer)
    // The floor is half a semitone under A0, not A0 itself: a flat A0 is
    // still A0, and cutting at exactly 27.5Hz dropped it.
    const isPitched = frequency >= PITCH_SEARCH_FLOOR && frequency < MAX_FREQUENCY

    backgroundRef.current ??= new SteadyBackground()
    const isBackground = backgroundRef.current.absorbs(getRMS(buffer), isPitched ? frequency : 0)

    // How loud the frame is does not matter, only that it holds a clear pitch:
    // a quiet guitar and a loud one are equally worth reading.
    if (isPitched && !isBackground) {
      if (signalHoldTimerRef.current) {
        window.clearTimeout(signalHoldTimerRef.current)
        signalHoldTimerRef.current = null
      }

      const noteInfo = noteDetectorRef.current.detectNote(
        frequency,
        referenceFreqRef.current,
        useFlatsRef.current
      )

      if (noteInfo) {
        signalDetectedRef.current = true
        setSignalDetected(true)
        setCurrentFrequency(frequency)
        setDisplayFrequency(noteInfo.smoothedFrequency)
        setCurrentNote(noteInfo.note)
        setCurrentNoteWithoutOctave(noteInfo.noteName)
        setCurrentOctave(noteInfo.octave)
        setCents(noteInfo.cents)
        setTuningStatus(noteInfo.tuningStatus)
        setIsNoteLocked(noteInfo.isLocked)
      }
    } else if (signalDetectedRef.current) {
      if (!signalHoldTimerRef.current) {
        signalHoldTimerRef.current = window.setTimeout(() => {
          resetDisplay()
          signalHoldTimerRef.current = null
        }, SIGNAL_HOLD_TIME)
      }
    } else {
      // Nothing on the panel yet: a new note has to be unbroken to get there.
      noteDetectorRef.current.reset()
    }
  }, [resetDisplay])

  /**
   * Start the analysis loop. Idempotent.
   */
  const startAnalysisLoop = useCallback(() => {
    if (analysisIntervalRef.current !== null) return
    // setInterval gives more predictable timing for audio than rAF (which throttles
    // when the tab is hidden — but visibility-change handles resume separately)
    analysisIntervalRef.current = window.setInterval(analyzeAudio, ANALYSIS_INTERVAL)
  }, [analyzeAudio])

  /**
   * Stop the analysis loop (without tearing down the AudioContext).
   */
  const stopAnalysisLoop = useCallback(() => {
    if (analysisIntervalRef.current !== null) {
      window.clearInterval(analysisIntervalRef.current)
      analysisIntervalRef.current = null
    }
    if (signalHoldTimerRef.current !== null) {
      window.clearTimeout(signalHoldTimerRef.current)
      signalHoldTimerRef.current = null
    }
    backgroundRef.current?.pause()
  }, [])

  /**
   * Release audio resources without touching React state. Safe to call after unmount.
   *
   * Returns a Promise that resolves once the AudioContext has fully closed.
   * The retry flow MUST await this before creating a new context (otherwise we
   * race the previous context's close()). Unmount can fire-and-forget — see usage.
   */
  const cleanupResources = useCallback(async (): Promise<void> => {
    stopAnalysisLoop()

    // Reset the note detector so a stale frequency buffer / locked note from a
    // previous session doesn't bias the first reading after a retry.
    noteDetectorRef.current?.reset()
    // The next microphone may be another one, with its own hum.
    backgroundRef.current = null

    const analyzer = audioAnalyzerRef.current
    audioAnalyzerRef.current = null
    if (analyzer) {
      pendingCleanupRef.current = analyzer.cleanup()
    }
    await pendingCleanupRef.current
  }, [stopAnalysisLoop])

  /**
   * The context started or stopped by itself: a phone call or Siri interrupts
   * it on iOS, and a slow device can start it after the resume timeout. While
   * it is stopped the analyser repeats its last frame, so the reading is
   * cleared rather than left frozen on the panel.
   */
  const handleRunningChange = useCallback(
    (running: boolean) => {
      if (isUnmountedRef.current) return
      setNeedsUserGesture(!running)
      if (running) {
        startAnalysisLoop()
      } else {
        stopAnalysisLoop()
        resetDisplay()
      }
    },
    [startAnalysisLoop, stopAnalysisLoop, resetDisplay],
  )

  /**
   * Initialise the analyzer + detector and start the analysis loop based on the result.
   * Used by the mount effect and the retry action.
   */
  const initialise = useCallback(async () => {
    if (!audioAnalyzerRef.current) {
      audioAnalyzerRef.current = new AudioAnalyzer((message) => {
        if (isUnmountedRef.current) return
        setError(message)
        // The microphone can also fail mid-session, with a note on the panel.
        stopAnalysisLoop()
        resetDisplay()
      }, handleRunningChange)
    }
    if (!noteDetectorRef.current) {
      noteDetectorRef.current = new NoteDetector()
    }

    const result = await audioAnalyzerRef.current.initialize()

    // "cancelled": the analyzer was torn down mid-initialise, and whoever tore
    // it down owns the state from here.
    if (isUnmountedRef.current || result === "cancelled") return

    setIsInitializing(false)

    if (result === "success") {
      startAnalysisLoop()
    } else if (result === "needs-gesture") {
      setNeedsUserGesture(true)
    }
    // "error" — message already delivered through the onError callback
  }, [startAnalysisLoop, stopAnalysisLoop, resetDisplay, handleRunningChange])

  /**
   * Resume a suspended AudioContext from inside a user-gesture handler.
   * Required when the page loads without prior interaction.
   */
  const startWithGesture = useCallback(async () => {
    if (!audioAnalyzerRef.current) {
      await initialise()
      return
    }

    const running = await audioAnalyzerRef.current.resume()
    // Guard against unmount during the async resume() — without this, the
    // setState calls below would land on an unmounted component.
    if (isUnmountedRef.current) return
    if (running) {
      setNeedsUserGesture(false)
      startAnalysisLoop()
    }
  }, [initialise, startAnalysisLoop])

  /**
   * Retry initialisation after a failure. Tears down any partial state first
   * so we get a clean attempt — important after a permission denial where
   * the user may have changed their browser setting.
   */
  const retry = useCallback(async () => {
    const attempt = ++retryAttemptRef.current
    // Reset here rather than inside initialise(): on mount these already hold
    // their initial values, and setting them again from the mount effect is a
    // synchronous setState-in-effect for nothing. Set before the close() wait
    // below so the click shows progress (and the Try again button goes away)
    // at once.
    setError(null)
    setNeedsUserGesture(false)
    setIsInitializing(true)
    // Must await cleanupResources so the previous AudioContext fully closes
    // before we create a new one (Web Audio spec: creation-blocking resources
    // are only released after close() resolves).
    await cleanupResources()
    // The analyzer ref is already empty during that wait, so an unmount (the
    // user switching to the Tempo tab) has nothing to release, and a second
    // retry() would wait on the same close() and initialise too. Carrying on
    // in either case would open a microphone stream nothing ever stops.
    if (isUnmountedRef.current || attempt !== retryAttemptRef.current) return
    resetDisplay()
    await initialise()
  }, [initialise, cleanupResources, resetDisplay])

  // Resume AudioContext when user returns to the tab (handles iOS Safari "interrupted" state)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible" || !audioAnalyzerRef.current) return

      audioAnalyzerRef.current.resume().then((running) => {
        if (isUnmountedRef.current) return
        if (running) {
          setNeedsUserGesture(false)
          startAnalysisLoop()
        } else if (audioAnalyzerRef.current?.isSuspended()) {
          // Couldn't resume without a gesture — surface the prompt again
          setNeedsUserGesture(true)
        }
      })
    }
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange)
  }, [startAnalysisLoop])

  // Initialize tuner on mount, request mic permissions immediately
  useEffect(() => {
    isUnmountedRef.current = false

    initialise().catch((err) => {
      if (!isUnmountedRef.current) {
        console.error("Tuner initialization failed:", err)
        setError("Couldn't start the tuner. Please try again.")
        setIsInitializing(false)
      }
    })

    return () => {
      isUnmountedRef.current = true
      // Resource-only cleanup on unmount — resetDisplay() would schedule setState
      // on an unmounted component. UI reset isn't needed since the component is gone.
      // Fire-and-forget: we don't want to block React's unmount on close() resolving.
      // Caveat: under React strict mode in development, the cleanup → re-mount
      // sequence can briefly overlap the previous AudioContext's pending close()
      // with a new context. Acceptable in dev only; production never double-mounts.
      void cleanupResources()
    }
  }, [initialise, cleanupResources])

  // Actions
  const toggleNotation = useCallback(() => {
    setUseFlats((prev) => !prev)
  }, [])

  const toggleOctaveDisplay = useCallback(() => {
    setShowOctave((prev) => !prev)
  }, [])

  const adjustReferenceFreq = useCallback((increment: number) => {
    setReferenceFreq((prev) => {
      const newFreq = Math.min(MAX_A4_FREQ, Math.max(MIN_A4_FREQ, prev + increment))
      return Number.parseFloat(newFreq.toFixed(1))
    })
  }, [])

  const resetReferenceFreq = useCallback(() => {
    setReferenceFreq(DEFAULT_A4_FREQ)
  }, [])

  const state: TunerState = {
    currentFrequency,
    displayFrequency,
    currentNote,
    currentNoteWithoutOctave,
    currentOctave,
    tuningStatus,
    cents,
    signalDetected,
    error,
    useFlats,
    showOctave,
    referenceFreq,
    isNoteLocked,
    needsUserGesture,
    isInitializing,
  }

  const actions: TunerActions = {
    toggleNotation,
    toggleOctaveDisplay,
    adjustReferenceFreq,
    resetReferenceFreq,
    startWithGesture,
    retry,
  }

  return [state, actions]
}

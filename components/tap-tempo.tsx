import { useState, useEffect, useCallback, useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from "react"
import { Metronome } from "@/components/metronome"
import { Section } from "@/components/ui/section"
import { SegmentDisplay } from "@/components/ui/segment-display"
import { useSetting } from "@/hooks/use-setting"

// Anything that owns its own Enter/Space activation. Module scope: it is frozen
// config, and inside the component it would be rebuilt every render and read by
// an effect that does not list it as a dependency.
const INTERACTIVE = "button, [role='button'], [role='tab'], a[href], input, select, textarea"

// An open dropdown list owns every key — arrows, Enter, and letters for its
// typeahead — so nothing typed into it is a tap.
const OPEN_LIST = "[role='listbox']"

/**
 * Whether a key press can be a tap at all. Holding a key auto-repeats it ~30
 * times a second (each repeat read as a tap, so a held key showed ~1800 BPM);
 * a chord with Ctrl/Cmd/Alt is a shortcut; and Tab, Escape, the arrows and the
 * other named keys move focus or drive the focused control. What is left is
 * every printable key, Space and Enter.
 */
const isTapKey = (e: KeyboardEvent): boolean => {
  if (e.repeat || e.isComposing) return false
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  return e.key.length === 1 || e.key === "Enter"
}

const DEFAULT_BPM = 120

// A pause longer than this ends a run of taps.
const RESET_GAP_MS = 2000

// The reading averages the last 8 taps of the current run. The run is the tail
// of the history in press order, so those 8 are always the newest 8 kept, and
// keeping 8 is enough for a late commit to join a run or bridge a pause.
const MAX_TAPS = 8

export default function TapTempo() {
  const [taps, setTaps] = useState<number[]>([])
  const [tempo, setTempo] = useSetting("tempo")
  // A lone tap after a pause: the reading shown belongs to the last run. The
  // metronome keeps its tempo until the next tap gives a new one.
  const [isCounting, setIsCounting] = useState(false)
  const bpm = isCounting ? null : tempo
  const [isAnimating, setIsAnimating] = useState(false)
  const [isMetronomePlaying, setIsMetronomePlaying] = useState(false)
  const [currentBeat, setCurrentBeat] = useState(0)

  const calculateBPM = useCallback((tapTimes: number[]) => {
    if (tapTimes.length < 2) return null

    // Calculate time differences between taps
    const intervals = []
    for (let i = 1; i < tapTimes.length; i++) {
      intervals.push(tapTimes[i] - tapTimes[i - 1])
    }

    // Calculate average interval
    const averageInterval = intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length

    // Two taps inside the same millisecond would read as Infinity BPM
    if (averageInterval <= 0) return null

    // Convert to BPM (60000 ms in a minute)
    // No upper limit here - we want to calculate the exact BPM
    return Math.round(60000 / averageInterval)
  }, [])

  // `now` is when the tap happened, which for a touch is when the finger
  // landed rather than when this runs.
  const handleTap = useCallback((now: number = Date.now()) => {
    // Sorted, because a touch is committed on release but stamped with its
    // press time, so it can arrive after a tap that came later. Taps from
    // before a pause are kept too: a press still held across it can bridge it.
    const newTaps = [...taps, now].sort((a, b) => a - b).slice(-MAX_TAPS)
    setTaps(newTaps)

    // The current run is every tap after the last pause, found in press
    // order. Comparing a tap with the last one stored joined two presses
    // across a pause when the later one lifted first, and threw away taps
    // that a press still held was about to bridge.
    let runStart = 0
    for (let i = 1; i < newTaps.length; i++) {
      if (newTaps[i] - newTaps[i - 1] > RESET_GAP_MS) runStart = i
    }
    const run = newTaps.slice(runStart)

    if (run.length >= 2) {
      const tapped = calculateBPM(run)
      setIsCounting(tapped === null)
      if (tapped !== null) setTempo(tapped)
    } else if (newTaps.length > 1) {
      setIsCounting(true)
      return
    }

    // Trigger animation
    setIsAnimating(true)
    setTimeout(() => setIsAnimating(false), 100)
  }, [taps, calculateBPM, setTempo])

  // Tapping tempo with any key, from anywhere on the page, is the intended
  // behaviour — but Enter and Space are special: the browser turns them into a
  // click on whatever control has focus. Letting them through here too meant
  // activating ANY control also logged a tap. Measured on the metronome toggle
  // and the +/− tempo keys, both of which quietly corrupted the average.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isActivationKey = e.key === "Enter" || e.code === "Space"
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest(OPEN_LIST)) return
      // The focused control owns this press — including the tap pad, whose
      // native click calls handleTap once on its own.
      if (isActivationKey && target?.closest(INTERACTIVE)) return

      // Space would scroll the page. Cancelled before the tap filter, because
      // a held Space auto-repeats and every repeat scrolls too, tap or not.
      if (e.code === "Space" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
      }

      if (!isTapKey(e)) return
      handleTap()
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [handleTap])

  // Stable on purpose: the metronome reports through an effect keyed on this
  // callback, so a new function every render re-ran that effect on every
  // render — and while the downbeat was lit, each run restarted a 100ms flash
  // that re-rendered this component, which re-ran the effect, for as long as
  // the beat lasted.
  const handleMetronomeStateChange = useCallback((playing: boolean, beat: number) => {
    setIsMetronomePlaying(playing)
    setCurrentBeat(beat)
  }, [])

  // The downbeat lights the pad, so the pad is the visual metronome too. The
  // metronome reports the beat that is sounding, zero-based, so the downbeat
  // is 0 — it used to report the NEXT beat, which lit the pad ahead of the
  // click.
  const isDownbeat = isMetronomePlaying && currentBeat === 0

  // The pointer whose press has already tapped, so the click that trails it
  // is not counted a second time. Deduping on click.detail instead dropped
  // Firefox's assistive-tech activation, which clicks with detail 1 and sends
  // no pointer event at all. The id, not just a flag, so only that pointer's
  // release or cancel can clear it: a touch lifted elsewhere while the mouse
  // was held let the mouse's own click count again.
  const clickPendingPointerRef = useRef<number | null>(null)

  // Fingers or styluses that have landed on the pad but are not yet known to
  // be presses rather than the start of a scroll, as press times keyed by
  // pointer, so two overlapping contacts each count.
  const pendingPressesRef = useRef(new Map<number, number>())

  const padRef = useRef<HTMLButtonElement>(null)

  // A mouse press released off the pad gets no click, so nothing would clear
  // the pointer above, and it would swallow the next click-only activation (an
  // assistive-tech press). A release anywhere outside the pad ends that
  // pointer's gesture, including a pending finger or stylus press, which a
  // later release on the pad with the same pointer id would otherwise commit.
  useEffect(() => {
    const handlePointerUp = (e: globalThis.PointerEvent) => {
      if (e.target instanceof Node && padRef.current?.contains(e.target)) return
      pendingPressesRef.current.delete(e.pointerId)
      if (clickPendingPointerRef.current === e.pointerId) clickPendingPointerRef.current = null
    }
    window.addEventListener("pointerup", handlePointerUp)
    return () => window.removeEventListener("pointerup", handlePointerUp)
  }, [])

  // A pointer tap is timed from the moment the finger or button goes down —
  // the musical hit — not from release, which would add however long each
  // press was held to every interval. A mouse press is a tap at once. A
  // finger or stylus (Apple Pencil, S Pen) is not yet: the browser has still
  // to decide whether it is starting a scroll or a pinch, so the press is held
  // until pointerup and committed with its press time, or dropped on
  // pointercancel, which is what the browser sends when it takes the pointer
  // over. Counting it on pointerdown read a swipe that began on the pad as a
  // beat.
  const handlePadPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    clickPendingPointerRef.current = e.pointerId
    if (e.pointerType === "touch" || e.pointerType === "pen") {
      pendingPressesRef.current.set(e.pointerId, Date.now())
      return
    }
    handleTap()
  }

  const handlePadPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const pressTime = pendingPressesRef.current.get(e.pointerId)
    if (pressTime === undefined) return
    pendingPressesRef.current.delete(e.pointerId)
    handleTap(pressTime)
  }

  const handlePadPointerCancel = (e: PointerEvent<HTMLButtonElement>) => {
    if (clickPendingPointerRef.current === e.pointerId) clickPendingPointerRef.current = null
    pendingPressesRef.current.delete(e.pointerId)
  }

  // Keyboard and assistive-tech activation arrive as a click with no pointer
  // press behind it, and tap here; a pointer press's own click does not.
  const handlePadClick = () => {
    if (clickPendingPointerRef.current !== null) {
      clickPendingPointerRef.current = null
      return
    }
    handleTap()
  }

  const handlePadKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "Enter" && e.key !== " ") return
    // The keyboard is activating the pad, so no pointer press is in flight; a
    // press that was dragged off and never clicked must not swallow this one.
    clickPendingPointerRef.current = null
    // A held Enter makes the browser click the button again on every repeat,
    // ~30 times a second. Cancelling the repeated keydown cancels that click.
    if (e.repeat) e.preventDefault()
  }
  const readout = bpm === null ? "---" : String(bpm)

  return (
    <div className="grid gap-6 split:grid-cols-2">
      <Section title="Tap tempo" tone="red">
        <div className="flex flex-1 flex-col gap-4">
          <div className="lens flex items-baseline justify-between gap-4 px-5 py-4" data-testid="bpm-readout">
            <SegmentDisplay value={readout.padStart(3)} className="h-20 narrow:h-16 sm:h-24" />
            <span className="sr-only">{readout}</span>
            <span className="text-lg leading-0 font-semibold">BPM</span>
          </div>

          {/* A real <button>, so focus and activation are the browser's. Its
              keyboard activation arrives as a click, which the window listener
              above steps aside for: handling the keydown too counted one Enter
              as two taps. */}
          <button
            type="button"
            className="pad flex min-h-32 flex-1 cursor-pointer flex-col items-center justify-center select-none"
            ref={padRef}
            onPointerDown={handlePadPointerDown}
            onPointerUp={handlePadPointerUp}
            onPointerCancel={handlePadPointerCancel}
            onClick={handlePadClick}
            onKeyDown={handlePadKeyDown}
            data-lit={isAnimating || isDownbeat}
            aria-label="Tap to set tempo"
          >
            <span className="pointer-events-none text-3xl font-semibold">Tap</span>
            <span className="pointer-events-none text-base pointer-coarse:hidden">or press any key</span>
          </button>
        </div>
      </Section>

      <Metronome
        bpm={tempo ?? DEFAULT_BPM}
        // Any BPM is accepted here; the metronome clamps what it plays.
        onBpmChange={(next) => {
          setIsCounting(false)
          setTempo(next)
        }}
        onStateChange={handleMetronomeStateChange}
      />
    </div>
  )
}

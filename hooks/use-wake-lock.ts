import { useEffect, useState } from "react"

// Safari grants a page its first lock only during a gesture, and the tuner can
// start listening without one. So any tap or key press asks again.
const GESTURES = ["click", "touchend", "keydown"] as const

/**
 * Keep the screen on while `isActive`. Browsers without the Screen Wake Lock
 * API (Safari before 16.4, Firefox before 126) dim it as they always did.
 */
export const useWakeLock = (isActive: boolean): void => {
  useEffect(() => {
    if (!isActive || !("wakeLock" in navigator)) return

    let lock: WakeLockSentinel | null = null
    let isAsking = false
    let isDone = false

    // The browser drops the lock whenever the page is hidden, so it is asked
    // for again each time the page comes back.
    const request = async () => {
      if (isAsking || document.visibilityState !== "visible" || (lock && !lock.released)) return
      isAsking = true
      try {
        const granted = await navigator.wakeLock.request("screen")
        if (isDone) await granted.release()
        else lock = granted
      } catch {
        // Refused, by a battery saver for one. The screen dims as usual.
      }
      isAsking = false
    }

    void request()
    document.addEventListener("visibilitychange", request)
    GESTURES.forEach((gesture) => document.addEventListener(gesture, request))
    return () => {
      isDone = true
      document.removeEventListener("visibilitychange", request)
      GESTURES.forEach((gesture) => document.removeEventListener(gesture, request))
      lock?.release().catch(() => {})
    }
  }, [isActive])
}

/** Whether `isBusy` has been false for `ms`, counted from when the page was last opened or returned to. */
export const useIsIdle = (isBusy: boolean, ms: number): boolean => {
  const [isIdle, setIsIdle] = useState(false)
  useEffect(() => {
    if (isBusy) return
    let timer = 0
    const restart = () => {
      window.clearTimeout(timer)
      setIsIdle(false)
      timer = window.setTimeout(() => setIsIdle(true), ms)
    }
    restart()
    document.addEventListener("visibilitychange", restart)
    return () => {
      document.removeEventListener("visibilitychange", restart)
      window.clearTimeout(timer)
      setIsIdle(false)
    }
  }, [isBusy, ms])
  return isIdle && !isBusy
}

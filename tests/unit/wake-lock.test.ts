import { act, cleanup, fireEvent, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useIsIdle, useWakeLock } from "@/hooks/use-wake-lock"
import { mockWakeLock } from "@/tests/helpers/wake-lock"

let screenLock: ReturnType<typeof mockWakeLock>

const setVisibility = (next: DocumentVisibilityState) => act(async () => screenLock.setVisibility(next))

beforeEach(() => {
  screenLock = mockWakeLock()
})

afterEach(() => {
  cleanup()
  screenLock.restore()
  vi.useRealTimers()
})

describe("useWakeLock", () => {
  it("holds the screen on only while active", async () => {
    const { rerender } = renderHook(({ on }) => useWakeLock(on), { initialProps: { on: false } })
    expect(screenLock.request).not.toHaveBeenCalled()

    await act(async () => rerender({ on: true }))
    expect(screenLock.held()).toBe(1)

    await act(async () => rerender({ on: false }))
    expect(screenLock.held()).toBe(0)

    // Nothing is left behind to ask for a lock nobody would release.
    await setVisibility("hidden")
    await setVisibility("visible")
    await act(async () => fireEvent.click(document.body))
    expect(screenLock.held()).toBe(0)
  })

  it("asks again when the page comes back", async () => {
    await act(async () => {
      renderHook(() => useWakeLock(true))
    })
    await setVisibility("hidden")
    expect(screenLock.held()).toBe(0)
    await setVisibility("visible")
    expect(screenLock.held()).toBe(1)
  })

  // Regression: Safari refuses a page's first request unless a gesture is
  // under way, and the tuner starts listening without one.
  it.each(["click", "touchEnd", "keyDown"] as const)("asks again on a %s after a refusal", async (gesture) => {
    screenLock.request.mockRejectedValueOnce(new DOMException("no gesture", "NotAllowedError"))
    await act(async () => {
      renderHook(() => useWakeLock(true))
    })
    expect(screenLock.held()).toBe(0)

    await act(async () => fireEvent[gesture](document.body))
    expect(screenLock.held()).toBe(1)
    await act(async () => fireEvent[gesture](document.body))
    expect(screenLock.request).toHaveBeenCalledTimes(2)
  })

  it("lets go of a lock granted after it stopped being needed", async () => {
    let allow = () => {}
    screenLock.request.mockImplementation(async () => {
      await new Promise<void>((resolve) => (allow = resolve))
      return screenLock.grant()
    })
    const { unmount } = renderHook(() => useWakeLock(true))
    unmount()
    await act(async () => allow())
    expect(screenLock.locks).toHaveLength(1)
    expect(screenLock.held()).toBe(0)
  })

  it("does nothing in a browser without the API", () => {
    delete (navigator as { wakeLock?: unknown }).wakeLock
    expect(() => renderHook(() => useWakeLock(true))).not.toThrow()
  })
})

describe("useIsIdle", () => {
  it("turns true after a quiet spell and false again at the first sound", () => {
    vi.useFakeTimers()
    const { result, rerender } = renderHook(({ busy }) => useIsIdle(busy, 1000), { initialProps: { busy: false } })
    act(() => vi.advanceTimersByTime(999))
    expect(result.current).toBe(false)
    act(() => vi.advanceTimersByTime(1))
    expect(result.current).toBe(true)
    rerender({ busy: true })
    expect(result.current).toBe(false)
    rerender({ busy: false })
    expect(result.current).toBe(false)
  })

  it("starts counting again when the page comes back", async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useIsIdle(false, 1000))
    await setVisibility("hidden")
    act(() => vi.advanceTimersByTime(5000))
    await setVisibility("visible")
    expect(result.current).toBe(false)
    act(() => vi.advanceTimersByTime(1000))
    expect(result.current).toBe(true)
  })
})

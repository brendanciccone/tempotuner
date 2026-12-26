import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useIsIdle, useWakeLock } from "@/hooks/use-wake-lock"

let locks: { released: boolean; release: () => Promise<void> }[] = []
const request = vi.fn()
let visibility: DocumentVisibilityState = "visible"

const setVisibility = async (next: DocumentVisibilityState) => {
  visibility = next
  // The browser drops every lock of a hidden page.
  if (next === "hidden") locks.forEach((lock) => (lock.released = true))
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"))
  })
}

beforeEach(() => {
  locks = []
  visibility = "visible"
  request.mockReset().mockImplementation(async () => {
    const lock = {
      released: false,
      release: async () => {
        lock.released = true
      },
    }
    locks.push(lock)
    return lock
  })
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true })
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  delete (navigator as { wakeLock?: unknown }).wakeLock
})

const held = () => locks.filter((lock) => !lock.released).length

describe("useWakeLock", () => {
  it("holds the screen on only while active", async () => {
    const { rerender, unmount } = renderHook(({ on }) => useWakeLock(on), { initialProps: { on: false } })
    expect(request).not.toHaveBeenCalled()

    await act(async () => rerender({ on: true }))
    expect(held()).toBe(1)

    await act(async () => rerender({ on: false }))
    expect(held()).toBe(0)
    unmount()
  })

  it("asks again when the page comes back", async () => {
    await act(async () => {
      renderHook(() => useWakeLock(true))
    })
    await setVisibility("hidden")
    expect(held()).toBe(0)
    await setVisibility("visible")
    expect(held()).toBe(1)
  })

  it("lets go of a lock granted after it stopped being needed", async () => {
    let grant = () => {}
    const granting = request.getMockImplementation()
    request.mockImplementation(async () => {
      await new Promise<void>((resolve) => (grant = resolve))
      return granting?.()
    })
    const { unmount } = renderHook(() => useWakeLock(true))
    unmount()
    await act(async () => grant())
    expect(locks).toHaveLength(1)
    expect(held()).toBe(0)
  })

  it("carries on when the lock is refused or the browser has none", async () => {
    request.mockRejectedValue(new DOMException("battery saver", "NotAllowedError"))
    await act(async () => {
      renderHook(() => useWakeLock(true))
    })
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
})

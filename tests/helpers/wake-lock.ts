import { vi } from "vitest"

/** Stand in for the Screen Wake Lock API, which jsdom lacks. */
export const mockWakeLock = () => {
  const locks: { released: boolean; release: () => Promise<void> }[] = []
  const grant = async () => {
    const lock = {
      released: false,
      release: async () => {
        lock.released = true
      },
    }
    locks.push(lock)
    return lock
  }
  const request = vi.fn(grant)
  let visibility: DocumentVisibilityState = "visible"
  const spy = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility)
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true })

  return {
    locks,
    grant,
    request,
    held: () => locks.filter((lock) => !lock.released).length,
    /** Hide or show the page. The browser drops every lock of a hidden one. */
    setVisibility: (next: DocumentVisibilityState) => {
      visibility = next
      if (next === "hidden") locks.forEach((lock) => (lock.released = true))
      document.dispatchEvent(new Event("visibilitychange"))
    },
    restore: () => {
      spy.mockRestore()
      delete (navigator as { wakeLock?: unknown }).wakeLock
    },
  }
}

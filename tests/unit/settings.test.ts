import { afterEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_SETTINGS, getSettings, reloadSettings, setSetting } from "@/utils/settings"

afterEach(() => {
  vi.restoreAllMocks()
})

const store = (value: unknown) => {
  window.localStorage.setItem("tempotuner", typeof value === "string" ? value : JSON.stringify(value))
  reloadSettings()
}

describe("settings", () => {
  it("remembers a setting across visits", () => {
    setSetting("referenceFreq", 442)
    setSetting("instrument", "bass")
    reloadSettings()
    expect(getSettings()).toEqual({ ...DEFAULT_SETTINGS, referenceFreq: 442, instrument: "bass" })
  })

  it.each([
    ["not JSON", "{"],
    ["not an object", [1, 2]],
    ["null", null],
    [
      "out of range or of the wrong type",
      { referenceFreq: 9000, useFlats: "yes", instrument: "kazoo", tempo: -3, timeSignature: "0/0", clicksPerBeat: 7 },
    ],
  ])("falls back to the defaults when storage holds something %s", (_, value) => {
    store(value)
    expect(getSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it("keeps the good values beside a bad one", () => {
    store({ referenceFreq: 9000, useFlats: true })
    expect(getSettings()).toEqual({ ...DEFAULT_SETTINGS, useFlats: true })
  })

  it("still works for the visit when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError")
    })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError")
    })
    reloadSettings()
    setSetting("useFlats", true)
    expect(getSettings().useFlats).toBe(true)
  })

  it("does not undo what another open tab saved", () => {
    expect(getSettings().tempo).toBeNull()
    // The other tab.
    window.localStorage.setItem("tempotuner", JSON.stringify({ tempo: 96 }))
    setSetting("useFlats", true)
    reloadSettings()
    expect(getSettings()).toEqual({ ...DEFAULT_SETTINGS, tempo: 96, useFlats: true })
  })
})

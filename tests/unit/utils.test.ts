import { describe, expect, it } from "vitest"
import { cn } from "@/lib/utils"

describe("cn", () => {
  it("returns an empty string for no input", () => {
    expect(cn()).toBe("")
  })

  it("drops falsy and conditional entries", () => {
    expect(cn("text-print", false, null, undefined, "", "uppercase")).toBe("text-print uppercase")
    expect(cn("text-print", { italic: false, uppercase: true })).toBe("text-print uppercase")
  })

  it("lets the last of two conflicting classes win, theme colours included", () => {
    expect(cn("text-print text-print-soft")).toBe("text-print-soft")
    expect(cn("px-2 px-4")).toBe("px-4")
  })

  it("keeps a size and a theme colour, which both start with text-", () => {
    expect(cn("text-lg text-led")).toBe("text-lg text-led")
  })
})

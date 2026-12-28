import { act } from "@testing-library/react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { expect, it, vi } from "vitest"
import App from "@/components/app"
import { readSegments } from "@/tests/helpers/read-segments"
import { reloadSettings, setSetting } from "@/utils/settings"

// The page is prerendered with the default settings, and React throws the whole
// panel away when the first render in the browser differs from it.
it("takes over the prerendered page when settings are saved", async () => {
  const container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = renderToString(<App />)

  setSetting("instrument", "bass")
  setSetting("referenceFreq", 442)
  setSetting("useFlats", true)
  reloadSettings()

  const onRecoverableError = vi.fn()
  const root = await act(async () => hydrateRoot(container, <App />, { onRecoverableError }))

  expect(onRecoverableError).not.toHaveBeenCalled()
  expect(container).toHaveTextContent("Bass tuner")
  expect(container).toHaveTextContent("442.0 Hz")
  // And lights it, which the text alone does not show.
  const a4 = [...container.querySelectorAll("[role='group'] .segments-small.segments-lit")].map((drawing) => readSegments(drawing.parentElement as Element).text)
  expect(a4).toEqual(["442.0"])

  await act(async () => root.unmount())
  container.remove()
})

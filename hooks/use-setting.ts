import { useCallback, useSyncExternalStore } from "react"
import { DEFAULT_SETTINGS, getSettings, setSetting, subscribeToSettings, type Settings } from "@/utils/settings"

/**
 * One remembered setting, as state. The prerendered page and the first render
 * in the browser both show the default, and the saved value follows at once.
 */
export const useSetting = <K extends keyof Settings>(key: K): [Settings[K], (value: Settings[K]) => void] => {
  const value = useSyncExternalStore(
    subscribeToSettings,
    () => getSettings()[key],
    () => DEFAULT_SETTINGS[key],
  )
  const setValue = useCallback((next: Settings[K]) => setSetting(key, next), [key])
  return [value, setValue]
}

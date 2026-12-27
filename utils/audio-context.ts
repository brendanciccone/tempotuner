/** How long to wait for a context to start before treating it as blocked. */
export const RESUME_TIMEOUT_MS = 500

/**
 * Ask an AudioContext to run and report whether it did, waiting a bounded time.
 *
 * The bound is the point. Outside a user gesture browsers do not reject
 * resume(), they leave its promise pending until the user interacts with the
 * page, so awaiting it bare can wait forever. A context that starts after the
 * timeout still fires `statechange`, which callers listen for.
 */
export const resumeAudioContext = async (
  context: AudioContext,
  timeoutMs: number = RESUME_TIMEOUT_MS,
): Promise<boolean> => {
  let timer: number | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = window.setTimeout(resolve, timeoutMs)
  })
  try {
    await Promise.race([context.resume(), timeout])
  } catch {
    // A refusal is reported through the state, like a timeout.
  } finally {
    window.clearTimeout(timer)
  }
  return context.state === "running"
}

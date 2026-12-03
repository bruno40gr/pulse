import { SIDEBAR_POLL_INTERVAL_MS } from './visible-polling'

/**
 * Load saved history once, then refresh it on focus or action. Saved history is
 * refreshed only after stored mode is confirmed; legacy Gmail detail loads once.
 * A timer is installed only when a caller explicitly asks for an interval.
 */
export function startStoredEmailRefresh(options: {
  load: (quiet: boolean) => Promise<boolean | undefined>
  visible: () => boolean
  schedule?: (tick: () => void, interval: number) => () => void
  intervalMs?: number
}) {
  let stopped = false, running = false, loaded = false, stored = false
  const refresh = async () => {
    if (stopped || running || !options.visible() || (loaded && !stored)) return
    running = true
    try {
      const result = await options.load(loaded)
      if (typeof result === 'boolean') { stored = result; loaded = true }
    } finally { running = false }
  }
  // The caller displays load failures; retain the last confirmed mode on error.
  const tick = () => { void refresh().catch(() => {}) }
  const requestedInterval = options.intervalMs ?? SIDEBAR_POLL_INTERVAL_MS
  const cancel = requestedInterval > 0 && options.schedule
    ? options.schedule(tick, requestedInterval)
    : () => {}
  tick()
  return {
    refresh: tick,
    stop: () => { stopped = true; cancel() },
  }
}
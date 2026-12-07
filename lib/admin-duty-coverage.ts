/** Who can cover an admin duty on a day, and why they cannot.
 *
 * Everything here is pure: minutes since midnight in, verdicts out. The screen and the API both
 * call it, so "free because a lesson was cancelled" is computed once, not twice.
 */

export type Interval = { from: number; to: number }
export type CoverageStaff = {
  id: string
  name: string
  /** Duties this person may perform. An empty list means the school has not restricted them. */
  dutyIds: string[]
  /** Their working window that day, after overrides and time off. */
  windows: Interval[]
  /** Teaching and other duties already in the day. */
  busy: { interval: Interval; why: string }[]
}
export type Verdict = { staffId: string; name: string; qualified: boolean; free: boolean; reason: string }

export function formatInterval(interval: Interval) {
  const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  return `${clock(interval.from)}–${clock(interval.to)}`
}

/** Subtract busy time from the available windows, so a gap is a real gap. */
export function freeWindows(available: Interval[], busy: Interval[]): Interval[] {
  let windows = available.map(item => ({ ...item })).filter(item => item.to > item.from)
  for (const block of busy) {
    windows = windows.flatMap(window => {
      if (block.to <= window.from || block.from >= window.to) return [window]
      return [
        ...(block.from > window.from ? [{ from: window.from, to: block.from }] : []),
        ...(block.to < window.to ? [{ from: block.to, to: window.to }] : []),
      ]
    })
  }
  return windows.filter(item => item.to > item.from)
}

/** A duty called Opening starts when the location opens; Closing ends when it closes. Anything else
 * may use the whole open day. No name match, no guess: the caller passes the window it will book. */
export function dutyWindow(name: string, hours: Interval | null, minutes = 60): Interval | null {
  if (!hours) return null
  if (/clos/i.test(name)) return { from: Math.max(hours.from, hours.to - minutes), to: hours.to }
  if (/open/i.test(name)) return { from: hours.from, to: Math.min(hours.to, hours.from + minutes) }
  return hours
}

export function dutyCoverage(dutyId: string, window: Interval, staff: readonly CoverageStaff[]): Verdict[] {
  return staff.map(person => {
    const qualified = person.dutyIds.length === 0 || person.dutyIds.includes(dutyId)
    if (!qualified) return { staffId: person.id, name: person.name, qualified, free: false, reason: 'Not qualified for this duty' }
    const available = freeWindows(person.windows, person.busy.map(item => item.interval))
    if (!available.length) return { staffId: person.id, name: person.name, qualified, free: false, reason: 'Not working that day' }
    const covering = available.find(gap => gap.from <= window.from && gap.to >= window.to)
    if (covering) return { staffId: person.id, name: person.name, qualified, free: true, reason: `Free ${formatInterval(covering)}` }
    const clash = person.busy.find(item => item.interval.from < window.to && window.from < item.interval.to)
    if (clash) return { staffId: person.id, name: person.name, qualified, free: false, reason: `Busy · ${clash.why} ${formatInterval(clash.interval)}` }
    return { staffId: person.id, name: person.name, qualified, free: false, reason: `Only free ${available.map(formatInterval).join(', ')}` }
  })
}

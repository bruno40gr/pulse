/** Who can cover an admin duty on a day, and why they cannot.
 *
 * Everything here is pure: minutes since midnight in, verdicts out. The screen and the API both
 * call it, so "free because a lesson was cancelled" is computed once, not twice.
 */

export type Interval = { from: number; to: number }
export type FreedSlot = {
  from: number
  to: number
  reason: string
  late: boolean
  cancelledAt?: string | null
}
export type CoverageStaff = {
  id: string
  name: string
  /** Duties this person may perform. An empty list means the school has not restricted them. */
  dutyIds: string[]
  /** Their working window that day, after overrides and time off. */
  windows: Interval[]
  /** Teaching and other duties already in the day. */
  busy: { interval: Interval; why: string }[]
  /** Optional location scope for event staffing shortlists. */
  locationIds?: string[]
  /** Direct contact details for same-day cover outreach. */
  phone?: string | null
  email?: string | null
  /** Slots freed earlier on this day by lesson cancellations. */
  freedSlots?: FreedSlot[]
}
export type Verdict = { staffId: string; name: string; qualified: boolean; free: boolean; reason: string }
export type ShortlistEntry = Verdict & {
  phone: string | null
  email: string | null
  freedReason: string | null
  freedLate: boolean
}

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

/** A duty has no slot of its own: the window is chosen when it is assigned, from the gaps in a
 * staff member's day. Only the location's open hours constrain it. */
export function dutyWindow(_name: string, hours: Interval | null): Interval | null {
  return hours
}

/** First 30 minutes of open hours (or full day if shorter) for checking who can open the academy. */
export function openingWindow(hours: Interval | null, minutes = 30): Interval | null {
  if (!hours || hours.to <= hours.from) return null
  return { from: hours.from, to: Math.min(hours.to, hours.from + minutes) }
}

/** Final 30 minutes of open hours (or full day if shorter) for checking who can close the academy. */
export function closingWindow(hours: Interval | null, minutes = 30): Interval | null {
  if (!hours || hours.to <= hours.from) return null
  return { from: Math.max(hours.from, hours.to - minutes), to: hours.to }
}

function matchingFreedSlot(freedSlots: readonly FreedSlot[] | undefined, window: Interval): FreedSlot | null {
  if (!freedSlots?.length) return null
  return freedSlots.find(slot => slot.from < window.to && window.from < slot.to) ?? null
}

export function dutyCoverage(dutyId: string, window: Interval, staff: readonly CoverageStaff[]): Verdict[] {
  return staff.map(person => {
    const qualified = person.dutyIds.length === 0 || person.dutyIds.includes(dutyId)
    if (!qualified) return { staffId: person.id, name: person.name, qualified, free: false, reason: 'Not qualified for this duty' }
    const available = freeWindows(person.windows, person.busy.map(item => item.interval))
    if (!available.length) return { staffId: person.id, name: person.name, qualified, free: false, reason: 'Not working that day' }
    const covering = available.find(gap => gap.from <= window.from && gap.to >= window.to)
    if (covering) {
      const freed = matchingFreedSlot(person.freedSlots, window)
      const reason = freed ? `Free ${formatInterval(covering)} · ${freed.reason}` : `Free ${formatInterval(covering)}`
      return { staffId: person.id, name: person.name, qualified, free: true, reason }
    }
    const clash = person.busy.find(item => item.interval.from < window.to && window.from < item.interval.to)
    if (clash) return { staffId: person.id, name: person.name, qualified, free: false, reason: `Busy · ${clash.why} ${formatInterval(clash.interval)}` }
    return { staffId: person.id, name: person.name, qualified, free: false, reason: `Only free ${available.map(formatInterval).join(', ')}` }
  })
}

/**
 * Ranked shortlist for any specific time window: opening, closing, same-day sick cover, or an event.
 * Returns contact details alongside the verdict so a manager can call or email straight from the list.
 */
export function windowShortlist(
  window: Interval,
  staff: readonly CoverageStaff[],
  options: { dutyId?: string | null; excludeStaffId?: string | null; locationId?: string | null } = {},
): ShortlistEntry[] {
  const { dutyId, excludeStaffId, locationId } = options
  const entries = staff
    .filter(person => !excludeStaffId || person.id !== excludeStaffId)
    .map<ShortlistEntry>(person => {
      const phone = person.phone ?? null
      const email = person.email ?? null
      const freed = matchingFreedSlot(person.freedSlots, window)
      const freedReason = freed ? `${freed.reason} (${formatInterval(freed)})` : null
      const freedLate = Boolean(freed?.late)

      if (locationId && person.locationIds && person.locationIds.length > 0 && !person.locationIds.includes(locationId)) {
        return { staffId: person.id, name: person.name, qualified: false, free: false, reason: 'Assigned to another location', phone, email, freedReason, freedLate }
      }
      if (dutyId) {
        const qualified = person.dutyIds.length === 0 || person.dutyIds.includes(dutyId)
        if (!qualified) {
          return { staffId: person.id, name: person.name, qualified: false, free: false, reason: 'Not qualified for this duty', phone, email, freedReason, freedLate }
        }
      }

      const available = freeWindows(person.windows, person.busy.map(item => item.interval))
      if (!available.length) {
        return { staffId: person.id, name: person.name, qualified: true, free: false, reason: 'Not working that day', phone, email, freedReason, freedLate }
      }
      const covering = available.find(gap => gap.from <= window.from && gap.to >= window.to)
      if (covering) {
        const reason = freed ? `Free ${formatInterval(covering)} · ${freed.reason}` : `Free ${formatInterval(covering)}`
        return { staffId: person.id, name: person.name, qualified: true, free: true, reason, phone, email, freedReason, freedLate }
      }
      const clash = person.busy.find(item => item.interval.from < window.to && window.from < item.interval.to)
      if (clash) {
        return { staffId: person.id, name: person.name, qualified: true, free: false, reason: `Busy · ${clash.why} ${formatInterval(clash.interval)}`, phone, email, freedReason, freedLate }
      }
      return { staffId: person.id, name: person.name, qualified: true, free: false, reason: `Only free ${available.map(formatInterval).join(', ')}`, phone, email, freedReason, freedLate }
    })

  return entries.sort((a, b) => {
    const rank = (item: ShortlistEntry) => (item.free ? 0 : item.qualified ? 1 : 2)
    return rank(a) - rank(b) || a.name.localeCompare(b.name)
  })
}


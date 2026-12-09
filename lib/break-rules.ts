import type { Interval } from '@/lib/admin-duty-coverage'
import { freeWindows } from '@/lib/admin-duty-coverage'

/**
 * Breaks a school must give, so no one can be booked over them.
 *
 * The rule set comes from the location's state, not from a constant: the school is in California
 * today, and the same shape carries Colorado (COMPS Order #38, rule 5) because its thresholds are
 * the same as California's. A state we have no rule for gets no invented breaks and says so.
 *
 * Sources: IWC Wage Orders 1–15 §11–12 and Labor Code §512 (CA); 7 CCR 1103-1 §5 (CO).
 */
export type BreakKind = 'rest' | 'meal'
/** A threshold is written the way the school writes it: "4 or more hours", "more than 6 hours". */
type Threshold = { atLeastHours?: number; moreThanHours?: number }
const reaches = (rule: Threshold, hours: number) => rule.moreThanHours !== undefined
  ? hours > rule.moreThanHours
  : hours >= (rule.atLeastHours ?? Number.POSITIVE_INFINITY)
export type BreakPolicy = {
  jurisdiction: 'CA' | 'CO' | 'none'
  name: string
  restMinutes: number
  /** Rests are placed at each four-hour mark of the day, so the spacing is separate from the count. */
  restEveryHours: number
  /** The school's rulebook: how many 10-minute breaks a day of this many hours owes. */
  rests: (Threshold & { count: number })[]
  restPaid: boolean
  /** One meal per rule the day reaches. `dueByHour` is measured from arrival. */
  meals: (Threshold & { minutes: number; dueByHour?: number })[]
  mealPaid: boolean
  note?: string
}
export type BreakPreference = {
  /** Stored on the teacher, from the school's own rulebook. Absent means they take the break. */
  waivesRests?: boolean
  waivesMeals?: boolean
}
export type RequiredBreak = { kind: BreakKind; interval: Interval; label: string; paid: boolean; citation: string; conflict?: boolean }

const california: BreakPolicy = {
  jurisdiction: 'CA', name: 'California', restMinutes: 10, restEveryHours: 4, restPaid: true,
  // Ten minutes net for each four hours or major fraction of four, which the Division reads as anything
  // over two hours: one rest from three and a half, a second past six, a third past ten, a fourth past
  // fourteen. Nothing is required below three and a half hours.
  rests: [{ atLeastHours: 3.5, count: 1 }, { moreThanHours: 6, count: 2 }, { moreThanHours: 10, count: 3 }, { moreThanHours: 14, count: 4 }],
  // 5 or more hours = ONE lunch; a second after ten.
  meals: [{ atLeastHours: 5, minutes: 30, dueByHour: 5 }, { moreThanHours: 10, minutes: 30, dueByHour: 10 }],
  mealPaid: false,
  note: 'Ten minutes net per four hours or major fraction: a rest is owed from three and a half hours, and the count keeps rising with the day.',
}
const colorado: BreakPolicy = {
  jurisdiction: 'CO', name: 'Colorado', restMinutes: 10, restEveryHours: 4, restPaid: true,
  rests: [{ atLeastHours: 4, count: 1 }, { atLeastHours: 8, count: 2 }],
  meals: [{ moreThanHours: 5, minutes: 30 }],
  mealPaid: false,
  note: 'A meal break should fall at least an hour after arrival and an hour before leaving, where practical.',
}
const unset: BreakPolicy = {
  jurisdiction: 'none', name: 'Not configured', restMinutes: 0, restEveryHours: 0, restPaid: false, rests: [], meals: [], mealPaid: false,
  note: 'This location has no state set, so no break rule is applied.',
}

/** A location's state decides its rule set. UK-style codes and full names are both accepted. */
export function breakPolicyFor(state?: string): BreakPolicy {
  switch ((state || '').trim().toUpperCase()) {
    case 'CA': case 'CALIF': case 'CALIFORNIA': return california
    case 'CO': case 'COLO': case 'COLORADO': return colorado
    default: return unset
  }
}

/** How many rest breaks the day earns: ten minutes net per four hours or major fraction of four. */
export function restBreakCount(hours: number, policy: BreakPolicy) {
  return policy.rests.reduce((count, rule) => reaches(rule, hours) ? Math.max(count, rule.count) : count, 0)
}

/** The meal rules a day of this length reaches. */
export function mealRules(hours: number, policy: BreakPolicy) {
  return policy.meals.filter(rule => reaches(rule, hours))
}

/** What the teacher asked for, kept on their record. Nothing recorded means they take the break. */
export function breakPreferenceOf(values?: Record<string, string> | null): BreakPreference {
  const yes = (value?: string) => (value || '').trim().toLowerCase() === 'yes'
  return { waivesRests: yes(values?.waivesRestBreaks), waivesMeals: yes(values?.waivesMealBreaks) }
}

const overlaps = (a: Interval, b: Interval) => a.from < b.to && b.from < a.to

export type PlannedBreak = RequiredBreak & { place?: Interval }

/** Total scheduled minutes, counting overlapping bookings once. */
export function workedMinutes(busy: readonly Interval[]) {
  const sorted = [...busy].filter(item => item.to > item.from).sort((a, b) => a.from - b.from)
  let total = 0
  let cursor = -1
  for (const item of sorted) {
    if (item.from >= cursor) { total += item.to - item.from; cursor = item.to }
    else if (item.to > cursor) { total += item.to - cursor; cursor = item.to }
  }
  return total
}

/** The clock time at which a given number of worked minutes has been reached. */
export function clockAtWorked(busy: readonly Interval[], minutes: number) {
  const rows = [...busy].filter(item => item.to > item.from).sort((a, b) => a.from - b.from)
  let accumulated = 0
  for (const row of rows) {
    const length = row.to - row.from
    if (accumulated + length >= minutes) return row.from + (minutes - accumulated)
    accumulated += length
  }
  return rows.at(-1)?.to ?? 0
}


/** Where the unavoidable breaks fall in one person's day. The count comes from the school's rulebook
 * measured over the hours worked in the day; the teacher's own preference can waive either kind, and a
 * waived lunch is still owed once the day runs past six hours. */
export function requiredBreaks(busy: readonly Interval[], policy: BreakPolicy, preference: BreakPreference = {}): PlannedBreak[] {
  const rows = [...busy].filter(item => item.to > item.from).sort((a, b) => a.from - b.from)
  if (!rows.length) return []
  const from = rows[0].from
  const to = Math.max(...rows.map(row => row.to))
  const worked = workedMinutes(rows)
  const hours = worked / 60
  const taken: PlannedBreak[] = []
  // A waived lunch still has to be given once the day passes six hours, and a second lunch cannot be
  // waived at all past twelve.
  const rules = mealRules(hours, policy)
  const meals = preference.waivesMeals
    ? rules.filter((rule, index) => (index === 0 ? hours > 6 : hours > 12))
    : rules
  for (const [index, meal] of meals.entries()) {
    const threshold = (meal.atLeastHours ?? meal.moreThanHours ?? 5) * 60
    // Due before that many hours of work: the latest start is that moment, less the meal itself.
    const dueBy = clockAtWorked(rows, threshold)
    const latest = meal.dueByHour === undefined ? to - meal.minutes : dueBy - meal.minutes
    const previousEnd = taken.filter(item => item.kind === 'meal').reduce((end, item) => Math.max(end, item.interval.to), from)
    const middle = clockAtWorked(rows, Math.min(worked / 2, threshold - meal.minutes))
    const start = Math.max(previousEnd, Math.min(Math.max(from, Math.round(middle / 15) * 15), Math.max(from, Math.min(latest, to - meal.minutes))))
    taken.push({ kind: 'meal', paid: policy.mealPaid, interval: { from: start, to: start + meal.minutes },
      place: { from: index === 0 ? from : previousEnd, to: meal.dueByHour === undefined ? to : dueBy },
      label: `${meal.minutes}-minute meal break${preference.waivesMeals ? (index === 0 ? ' (still owed past six hours)' : ' (still owed past twelve hours)') : ''}`,
      citation: `${policy.name}: ${meal.minutes} minutes for a day of ${meal.atLeastHours !== undefined ? `${meal.atLeastHours} hours or more` : `more than ${meal.moreThanHours} hours`}` })
  }
  // Nothing at all when the teacher waived the 10-minute breaks.
  const restCount = preference.waivesRests ? 0 : restBreakCount(hours, policy)
  for (let index = 0; index < restCount; index += 1) {
    // A rest is due once that many hours of work have been done: 20:00 for a shift that starts at 16:00,
    // whether the person then leaves at 20:00 or keeps working until 21:00. When the day earns a rest it
    // is too short to reach, it is taken before they leave rather than past the end of the shift: a break
    // that ran past the last booking is not the break the rule describes.
    const target = (index + 1) * policy.restEveryHours * 60
    const milestone = target >= worked
      ? to - policy.restMinutes
      : Math.round(clockAtWorked(rows, target) / 5) * 5
    // The four-hour mark can fall on a meal; the rest follows the meal rather than sitting in it.
    let start = milestone
    for (const meal of taken.filter(item => item.kind === 'meal')) {
      if (overlaps({ from: start, to: start + policy.restMinutes }, meal.interval)) start = meal.interval.to
    }
    // Never before it is owed; if teaching is back-to-back at that moment, it is taken as soon as the
    // person is free again.
    taken.push({ kind: 'rest', paid: policy.restPaid, interval: { from: start, to: start + policy.restMinutes },
      place: { from: milestone, to: Number.POSITIVE_INFINITY },
      label: `${policy.restMinutes}-minute rest break`, citation: `${policy.name}: ${policy.restMinutes} minutes at ${policy.restEveryHours} hours, and again past six` })
  }
  return taken.sort((a, b) => a.interval.from - b.interval.from)
}

/** The earliest free slot at or after the moment a break is due. A break is never moved earlier: one
 * pulled forward to a quiet morning is not the break the rule describes. */
function findSlot(free: readonly Interval[], ideal: number, minutes: number): number | null {
  const starts = free.filter(item => item.to - item.from >= minutes)
    .map(item => Math.min(Math.max(ideal, item.from), item.to - minutes))
    .filter(start => start >= ideal)
  return starts.length ? Math.min(...starts) : null
}

/** Take the placed minutes out of the free list, so two breaks can never share them. */
function take(free: Interval[], from: number, to: number) {
  const next: Interval[] = []
  for (const item of free) {
    if (item.to <= from || item.from >= to) { next.push(item); continue }
    if (item.from < from) next.push({ from: item.from, to: from })
    if (item.to > to) next.push({ from: to, to: item.to })
  }
  return next
}

/** The full break requirement for a day, measured by the hours actually worked. Nothing worked means
 * nothing owed: a break is a consequence of work, not of being available. `work` is what the person is
 * committed to; without it, their bookings are the work. */
export function dayBreaks(windows: readonly Interval[], state?: string, busy: readonly Interval[] = [], work?: readonly Interval[], preference: BreakPreference = {}) {
  const policy = breakPolicyFor(state)
  if (policy.jurisdiction === 'none' || !windows.length) return { policy, breaks: [] as RequiredBreak[] }
  const workedRows = (work ?? busy).filter(item => item.to > item.from).sort((a, b) => a.from - b.from)
  if (!workedRows.length) return { policy, breaks: [] as RequiredBreak[] }
  let free = freeWindows([...windows], [...busy])
  const placed: RequiredBreak[] = []
  for (const item of requiredBreaks(workedRows, policy, preference)) {
    const minutes = item.interval.to - item.interval.from
    // Search only inside the stretch this break belongs to, clipped to hours they are actually here.
    const place = item.place
    const room = place ? free.map(slot => ({ from: Math.max(slot.from, place.from), to: Math.min(slot.to, place.to) })).filter(slot => slot.to > slot.from) : free
    // Both a meal and a rest take the first free slot at or after the moment they are due.
    const start = findSlot(room, item.interval.from, minutes)
    // No room means the day does not allow a legal break. It is shown where it was due, flagged.
    if (start === null) { placed.push({ ...item, conflict: true }); continue }
    const interval = { from: start, to: start + minutes }
    // A meal taken after the moment it is due is flagged; the deadline is measured in hours worked.
    const deadline = item.kind === 'meal' ? policy.meals.find(meal => meal.minutes === minutes)?.dueByHour : undefined
    const dueBy = deadline === undefined ? undefined : clockAtWorked(workedRows, deadline * 60)
    placed.push({ ...item, interval, conflict: dueBy !== undefined && interval.to > dueBy })
    free = take(free, interval.from, interval.to)
  }
  return { policy, breaks: placed.sort((a, b) => a.interval.from - b.interval.from) }
}

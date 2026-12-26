import { addBillingDays, addBillingMonths, billingDate, type BillingRange } from './academy/academy-billing'
import { classCatalogueRate, estimateTuition, subscriptionRate } from './contact-subscription-rate'

type Scope = { tenant: string; account: string; student: string; enrollment: string }
type Subscription = Scope & Parameters<typeof subscriptionRate>[1] & {
  format?: 'private' | 'group' | 'semi'
  startsOn: string; endsBefore?: string; anchor: string
  override?: { cents: number; evidence: string }
  calendar?: BillingRange & { complete: boolean; confirmed: { id: string; date: string; originalDate?: string; minutes: number }[] }
}
type Batch = {
  tenant: string; account: string; day: string
  setup: Parameters<typeof subscriptionRate>[0]; revision: number
  subscriptions: Subscription[]
  // Include drafts and paid lines. An absent ledger cannot establish zero coverage.
  coverage: (Scope & BillingRange)[] | null
}
const date = (s: string) => /^20\d\d-/.test(s) && billingDate(s)
const money = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 999999999

// Always count from the original anchor so a short month cannot shift later cycles.
export function tuitionCycle(anchor: string, day: string, cadence: string) {
  if (!date(anchor) || !date(day) || day < anchor) return null
  const step = cadence === 'Weekly' ? 7 : cadence === 'Every two weeks' ? 14 : 0
  if (!step && cadence !== 'Monthly') return null
  const boundary = (n: number) => step ? addBillingDays(anchor, n * step) : addBillingMonths(anchor, n)
  let cycle = step ? Math.floor((Date.parse(day) - Date.parse(anchor)) / (86400000 * step)) :
    (Number(day.slice(0, 4)) - Number(anchor.slice(0, 4))) * 12 + Number(day.slice(5, 7)) - Number(anchor.slice(5, 7))
  if (boundary(cycle) > day) cycle--
  const cycleStart = boundary(cycle), end = boundary(cycle + 1)
  return { cycle, cycleStart, end }
}

/** One cycle containing the requested local day per subscription. No issuance or debit dates. */
export function simulateTuition(batch: Batch) {
  const { tenant, account, revision, day, subscriptions, coverage } = batch
  const scoped = (s: Scope) => s.tenant === tenant && s.account === account && s.student?.trim() && s.enrollment?.trim()
  if (!tenant?.trim() || !account?.trim() || !date(day) || !Number.isSafeInteger(revision) || revision < 0 ||
      !subscriptions.every(scoped) || new Set(subscriptions.map(s => s.enrollment)).size !== subscriptions.length)
    throw Error('Invalid billing scope or cycle')
  const owners = new Map(subscriptions.map(s => [s.enrollment, s.student]))
  if (coverage && coverage.some(c => !scoped(c) || !date(c.start) || !date(c.end) || c.end <= c.start ||
    (owners.has(c.enrollment) && owners.get(c.enrollment) !== c.student))) throw Error('Invalid tuition coverage')

  const rows = subscriptions.map(s => {
    const { student, enrollment, anchor, startsOn, endsBefore, override, calendar } = s
    const scope = { tenant, account, student, enrollment }
    const review = (reason: string) => ({ ...scope, status: 'review' as const, reason })
    if (!date(anchor) || !date(startsOn) || anchor > startsOn ||
        (endsBefore !== undefined && (!date(endsBefore) || endsBefore <= startsOn))) return review('Check subscription dates')
    if (day < anchor || (endsBefore && day >= endsBefore)) return { ...scope, status: 'inactive' as const }
    let rate
    const { format = 'private' } = s
    if (format !== 'private' && format !== 'group' && format !== 'semi') return review('Check enrollment format')
    try {
      rate = format === 'private' ? subscriptionRate(batch.setup, s) : classCatalogueRate(batch.setup, s, format)
    } catch { return review('Invalid school pricing') }
    if (!rate || !money(rate.amountCents)) return review('Check service, plan, level and duration')
    if (override !== undefined) {
      if (!override?.evidence?.trim() || !money(override.cents)) return review('Check agreed rate')
      rate = { ...rate, amountCents: override.cents }
    }
    const period = tuitionCycle(anchor, day, rate.cadence)
    if (!period) return review('Check cadence')
    const { cycle, cycleStart, end } = period
    const start = startsOn > cycleStart ? startsOn : cycleStart
    if (start >= end) return { ...scope, status: 'inactive' as const }
    if (endsBefore && endsBefore < end) return review('Review final partial cycle')
    if (!coverage) return review('Missing coverage records')
    const overlap = coverage.filter(c => c.enrollment === enrollment && c.start < end && c.end > start)
    if (overlap.length === 1 && overlap[0].start <= start && overlap[0].end >= end)
      return { ...scope, status: 'covered' as const, start, end }
    if (overlap.length) return review('Reconcile overlapping tuition')
    const byLesson = rate.unit === 'scheduledLesson' ||
      (start > cycleStart && rate.firstPeriod === 'Prorate by scheduled lessons')
    let counts
    if (byLesson) {
      if (calendar?.complete !== true || calendar.start !== cycleStart || calendar.end !== end)
        return review('Check full cycle calendar')
      const lessons = calendar.confirmed
      if (Array.isArray(lessons) && lessons.some(l => l.originalDate !== undefined &&
          (!date(l.originalDate) || l.originalDate < cycleStart || l.originalDate >= end ||
            (l.originalDate >= start) !== (l.date >= start)))) return review('Review lesson moved across billing boundary')
      if (!Array.isArray(lessons) || new Set(lessons.map(l => l.id)).size !== lessons.length ||
          lessons.some(l => !l.id?.trim() || !date(l.date) || l.date < cycleStart || l.date >= end || l.minutes !== s.minutes))
        return review('Check confirmed lessons')
      counts = { totalLessons: lessons.length, remainingLessons: lessons.filter(l => l.date >= start).length }
    }
    const result = estimateTuition(rate, { anchor, cycleStart, serviceStart: start, ...counts })
    if (!result || result.cycleEndExclusive !== end) return review('Check first period rule')
    return { ...scope, status: 'proposed' as const, cycle, start, end, tuitionCents: result.tuitionCents,
      terms: { ...rate, revision, format, service: s.service, plan: s.plan, anchor, startsOn, endsBefore, evidence: override?.evidence }, ...counts }
  })
  const total = rows.reduce((sum, row) => sum + (row.status === 'proposed' ? row.tuitionCents : 0), 0)
  return { rows, grossTuitionCents: rows.some(r => r.status === 'review') || !Number.isSafeInteger(total) ? null : total }
}

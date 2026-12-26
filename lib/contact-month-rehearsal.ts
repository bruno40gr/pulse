import { billingDate, monthCoverage } from './academy/academy-billing'
import { schoolCycle } from './contact-school-cycle'

type Snapshot = Parameters<typeof schoolCycle>[0] & {
  purpose?: string
  continuingPeriod?: { revision: number; start: string; endExclusive: string; issueDate: string; evidence: string }
}
type Candidate = Extract<ReturnType<typeof schoolCycle>['rows'][number], { status: 'candidate' }>
const byEnrollment = (a: { enrollment: string }, b: { enrollment: string }) =>
  a.enrollment < b.enrollment ? -1 : a.enrollment > b.enrollment ? 1 : 0

function totals(lines: Candidate[]) {
  const grossCents = lines.reduce((sum, line) => sum + line.scenarioCents, 0)
  const discountCents = lines.reduce((sum, line) => sum + line.discountCents, 0)
  const netCents = lines.reduce((sum, line) => sum + line.netCents, 0)
  if (![grossCents, discountCents, netCents].every(Number.isSafeInteger) || grossCents - discountCents !== netCents)
    throw Error('Tuition totals do not reconcile')
  return { grossCents, discountCents, netCents }
}

/** Rehearse whole accounts only. No coverage, payment instructions or authority to issue. */
export function rehearseMonth(input: Snapshot, mode: 'cycle' | 'schedule-scenario' = 'cycle') {
  const scenario = mode === 'schedule-scenario'
  if (scenario ? input.purpose !== mode : input.purpose !== undefined)
    throw Error('Use the matching school snapshot for this rehearsal')
  if (input.rows.some(r => !Array.isArray(r.lessons) || typeof r.boundaryMove !== 'boolean' ||
    (scenario ? r.makeupReview !== undefined || r.excludedMakeups !== undefined :
      typeof r.makeupReview !== 'boolean' || !Number.isSafeInteger(r.excludedMakeups) || Number(r.excludedMakeups) < 0)))
    throw Error('Incomplete calendar or makeup evidence')

  // A school-wide planning date cannot establish any student's continuation.
  const period = input.continuingPeriod
  if (period !== undefined) {
    const range = monthCoverage(input.month.slice(0,7), 1)
    if (!period || period.revision !== input.revision || period.start !== range.start ||
        period.endExclusive !== range.end || typeof period.issueDate !== 'string' || !billingDate(period.issueDate) ||
        typeof period.evidence !== 'string' || !period.evidence.trim())
      throw Error('Verify the continuing subscription period and issue date')
  }
  const rows = [...input.rows].sort(byEnrollment)
  const result = schoolCycle({ month: input.month, revision: input.revision, expected: input.expected,
    services: input.services, plans: input.plans, settings: input.settings, rows })
  const accounts = new Map<string, typeof result.rows>()
  const unassigned = []
  for (const line of result.rows) {
    if (!line.account) { unassigned.push(line); continue }
    const group = accounts.get(line.account) ?? []
    group.push(line)
    accounts.set(line.account, group)
  }
  const source = new Map(rows.map(row => [row.enrollment, row]))
  const services = new Map(input.services.map(service => [service.id, service.values.name]))
  const included: Candidate[] = []
  const groups = [...accounts].map(([account, entries]) => {
    const candidates = entries.filter((line): line is Candidate => line.status === 'candidate')
    const held = candidates.length !== entries.length
    if (!held) included.push(...candidates)
    const lines = entries.map(line => {
      const row = source.get(line.enrollment)
      if (!row) throw Error('Missing source subscription')
      const identity = { enrollment: line.enrollment, student: line.student, format: row.format }
      if (line.status === 'review' || held)
        return { ...identity, service: row.title, reason: line.status === 'review' ? line.reason : 'Review another subscription on this account' }
      return { ...identity, service: services.get(line.service), minutes: line.minutes,
        lessonDates: row.lessons.map(([day]) => day).sort(), excludedMakeups: scenario ? null : line.excludedMakeups,
        start: line.start, endExclusive: line.end, basis: line.basis, rateCents: line.rateCents,
        grossCents: line.scenarioCents, discounts: line.applied, discountCents: line.discountCents, netCents: line.netCents,
        needsPlanAssignment: row.plan === null, assumedSchoolRate: line.assumedSchoolRate, needsServiceLink: line.needsServiceLink }
    })
    const dates = !held && period ? { proposedIssueDate: period.issueDate } : {}
    return { account, ...dates, status: held ? 'review' : 'estimate', lines, estimate: held ? null : totals(candidates) }
  })
  const estimatedAccounts = groups.filter(group => group.estimate).length
  const dates = period ? { continuingPeriod: { start: period.start, endExclusive: period.endExclusive,
    issueDate: period.issueDate, continuationVerified: false } } : {}
  return { summary: { mode, ...dates, month: input.month, revision: input.revision, makeupCheck: scenario ? 'unavailable' : 'linked records',
    coverageChecked: false, amountDue: null, accounts: groups.length, estimatedAccounts,
    heldAccounts: groups.length - estimatedAccounts, unassigned: unassigned.length,
    subscriptions: rows.length, estimatedSubscriptions: included.length, endedSubscriptions: result.ended.length,
    heldSubscriptions: result.rows.length - included.length,
    lessons: included.reduce((sum, line) => sum + line.lessons, 0),
    estimate: included.length ? totals(included) : null }, groups, unassigned, ended: result.ended }
}

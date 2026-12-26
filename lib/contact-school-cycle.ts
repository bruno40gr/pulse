import { readCatalogueSettings } from './catalogue-settings'
import { tuitionDiscounts } from './contact-tuition-discounts'
import { addBillingDays, addBillingMonths, billingDate } from './academy/academy-billing'
import { simulateTuition } from './contact-cycle-simulation'
import { classCatalogueRate, subscriptionRate } from './contact-subscription-rate'
import { offeredLengths, ownPriceChoices, selection, type SetupRecord } from './school-setup-content'

type Row = {
  account: string | null; student: string; enrollment: string; format: string
  service: string | null; title: string | null; plan: string | null; level: string | null
  minutes: string | null; linked: boolean; terms: boolean
  endsOn?: string | null
  teacher?: boolean | null
  complete: boolean | null; boundaryMove?: boolean; lessons: [string, number][]
  makeupReview?: boolean; excludedMakeups?: number
}
type Snapshot = {
  month: string; revision: number; settings: string; services: SetupRecord[]; plans: SetupRecord[]
  expected: number; rows: Row[]
}

// Last day of service is inclusive. Never infer it from a calendar slot.
export function endedBeforeMonth(row: Pick<Row, 'endsOn'>, month: string) {
  return typeof row.endsOn === 'string' && billingDate(row.endsOn) && row.endsOn < month
}

function matchCatalogue(input: Snapshot, row: Row) {
  const { account, student, enrollment } = row
  const identity = { account, student, enrollment, linked: row.linked }
  const hold = (reason: string) => ({ ...identity, status: 'review' as const, reason })
  if (!account) return hold('Missing account')
  if (endedBeforeMonth(row, input.month)) return hold('Subscription ended before this month')
  if (row.endsOn != null && (typeof row.endsOn !== 'string' || !billingDate(row.endsOn) ||
      row.endsOn < addBillingDays(addBillingMonths(input.month, 1), -1)))
    return hold('Check subscription end date and final period')
  if (row.terms !== false) return hold('Check existing terms and coverage')
  if (row.format !== 'private' && row.format !== 'group' && row.format !== 'semi-private') return hold('Check enrollment format')
  const format = row.format === 'semi-private' ? 'semi' : row.format
  const services = input.services.filter(s => row.service !== null ? s.id === row.service :
    row.title && s.values.name.trim().toLowerCase() === row.title.trim().toLowerCase())
  if (services.length !== 1 || !services[0].id) return hold('Check service')
  const service = services[0], values = service.values
  if (!selection(values.formats).includes(format)) return hold('Service format mismatch')
  if (format !== 'private') {
    if (!row.service || !row.plan) return hold('Assign class service and plan')
    if (!selection(values.planIds).includes(row.plan)) return hold('Link class plan to service')
    if (!values.ownPrice) return hold('Confirm class pricing source')
  }
  const minutes = Number(row.minutes)
  if (!minutes || !offeredLengths(values, format).includes(minutes)) return hold('Check duration')
  const level = /^\d$/.test(row.level ?? '') ? 'level' + row.level : row.level?.toLowerCase().replace(/^level /, 'level')
  if (!level || !selection(values.levelIds).includes(level)) return hold('Check level')
  const links = selection(values.planIds)
  if (!Array.isArray(links) || new Set(links).size !== links.length ||
      links.some(id => input.plans.filter(p => p.id === id).length !== 1)) return hold('Check service plans')
  const candidates = input.plans.filter(p => p.values.kind === 'Subscription' &&
    (row.plan === null || row.plan === p.id) && (!links.length || links.includes(p.id)))
  if (candidates.length !== 1 || !candidates[0].id) return hold('Check plan assignment')
  const plan = candidates[0]
  if (values.ownPrice == null && (values.durationPrices || values.formatDurationPrices !== undefined)) return hold('Check service pricing')
  // Apply proposed links only to this copy. Never mutate the catalogue or enrolment.
  const setup = {
    school: [{ id: 'snapshot', values: { catalogueSettings: input.settings } }],
    services: [{ ...service, values: { ...values, ownPrice: values.ownPrice ?? ownPriceChoices[0],
      planIds: links.length ? values.planIds : JSON.stringify([plan.id]) } }],
    plans: input.plans,
  }
  return { status: 'matched' as const, identity, account, setup, service, plan, level, minutes, format,
    needsServiceLink: !links.length, assumedSchoolRate: values.ownPrice == null } as const
}

function propose(input: Snapshot, row: Row) {
  const match = matchCatalogue(input, row)
  if (match.status === 'review') return match
  const { month, revision } = input
  const { identity, account, setup, service, plan, level, minutes, needsServiceLink, assumedSchoolRate } = match
  const { student, enrollment } = identity
  const hold = (reason: string) => ({ ...identity, status: 'review' as const, reason })
  if (plan.values.cadence !== 'Monthly') return hold('Requires a verified cycle anchor')
  if (row.makeupReview && plan.values.basis === 'Per scheduled lesson') return hold('Review makeup booking link')
  if (row.boundaryMove && plan.values.basis === 'Per scheduled lesson') return hold('Review lesson moved across billing boundary')
  if (row.complete !== true || !row.lessons.length) return hold('Incomplete calendar')
  if (new Set(row.lessons.map(([day]) => day)).size !== row.lessons.length ||
      row.lessons.some(([day, length]) => !billingDate(day) || day.slice(0,7) !== month.slice(0,7) || length !== minutes))
    return hold('Check lesson dates and lengths')
  const tenant = 'snapshot'
  const result = simulateTuition({ tenant, account, revision, day: month, setup,
    // Hypothetical new term only. Zero prior coverage is a scenario assumption.
    coverage: [], subscriptions: [{ tenant, account, student, enrollment, service: service.id, plan: plan.id,
      format: match.format, level, minutes, startsOn: month, anchor: month, calendar: {
        start: month, end: addBillingMonths(month, 1), complete: true,
        confirmed: row.lessons.map(([date, minutes]) => ({ id: date, date, minutes })),
      } }] })
  const line = result.rows[0]
  if (line.status !== 'proposed') return hold('Check catalogue rules')
  return { ...identity, status: 'candidate' as const, service: service.id, plan: plan.id, level, minutes,
    format: row.format, needsServiceLink, assumedSchoolRate,
    start: month, end: line.end, lessons: row.lessons.length, excludedMakeups: row.excludedMakeups ?? 0, basis: line.terms.basis,
    rateCents: line.terms.amountCents, scenarioCents: line.tuitionCents }
}

function validateSnapshot(input: Snapshot) {
  if (!billingDate(input.month) || !input.month.endsWith('-01') || !Number.isSafeInteger(input.revision) ||
      input.revision < 0 || !input.expected || input.rows.length !== input.expected ||
      new Set(input.rows.map(r => r.enrollment)).size !== input.expected ||
      new Set(input.services.map(s => s.id)).size !== input.services.length ||
      new Set(input.plans.map(p => p.id)).size !== input.plans.length)
    throw Error('Invalid or incomplete school snapshot')
  const accounts = new Map<string, string | null>()
  for (const r of input.rows) {
    if (!r.student || !r.enrollment || (accounts.has(r.student) && accounts.get(r.student) !== r.account))
      throw Error('Inconsistent student scope')
    accounts.set(r.student, r.account)
  }
  const settings = readCatalogueSettings({ school: [{ id: 'snapshot', values: { catalogueSettings: input.settings } }] })
  if (!settings) throw Error('Missing school discount configuration')
  return settings
}

// A catalogue proposal cannot establish an agreement, a cycle anchor or prior coverage.
export function schoolTerms(input: Snapshot) {
  validateSnapshot(input)
  const rows = input.rows.map(row => {
    const { account, student, enrollment, linked, format } = row
    const scope = { account, student, enrollment, linked, format, revision: input.revision }
    const hold = (reason: string) => ({ ...scope, status: 'review' as const, reason })
    try {
      const match = matchCatalogue(input, row)
      if (match.status === 'review') return hold(match.reason)
      const selection = { service: match.service.id, plan: match.plan.id, level: match.level, minutes: match.minutes }
      const rate = match.format === 'private' ? subscriptionRate(match.setup, selection)
        : classCatalogueRate(match.setup, selection, match.format)
      if (!rate || !['Monthly', 'Weekly', 'Every two weeks'].includes(rate.cadence) || rate.amountCents < 0)
        return hold('Check catalogue rules')
      return { ...scope, status: 'provisional' as const, ...selection, catalogueRate: rate,
        needsPlanAssignment: row.plan === null, needsServiceLink: match.needsServiceLink,
        assumedSchoolRate: match.assumedSchoolRate, anchor: null, effectiveFrom: null }
    } catch (error) {
      if (error instanceof SyntaxError) return hold('Invalid catalogue data')
      throw error
    }
  })
  const review: Record<string, number> = {}
  for (const row of rows) if (row.status === 'review') review[row.reason] = (review[row.reason] ?? 0) + 1
  const provisional = rows.filter(row => row.status === 'provisional')
  return { summary: { revision: input.revision, active: rows.length, provisional: provisional.length,
    missingNativeLinks: rows.filter(row => !row.linked).length,
    needsPlanAssignment: provisional.filter(row => row.needsPlanAssignment).length,
    needsServiceLinks: provisional.filter(row => row.needsServiceLink).length,
    assumedSchoolRates: provisional.filter(row => row.assumedSchoolRate).length,
    review, amountDue: null }, rows }
}

export function schoolCycle(input: Snapshot) {
  if ('purpose' in input && input.purpose === 'agreements') throw Error('Agreement evidence cannot be used for billing')
  if ('purpose' in input) throw Error('Use the matching rehearsal for this snapshot')
  const settings = validateSnapshot(input)
  const ended = input.rows.filter(r => endedBeforeMonth(r, input.month))
    .map(({account, student, enrollment, endsOn}) => ({account, student, enrollment, endsOn}))
  const current = input.rows.filter(r => !endedBeforeMonth(r, input.month))
  // Count the full active roster, including classes whose own price is still under review.
  const family = new Map<string, Set<string>>()
  const active = new Map<string, number>()
  for (const r of current) {
    if (!r.account) continue
    if (!family.has(r.account)) family.set(r.account, new Set())
    family.get(r.account)?.add(r.student)
    active.set(r.student, (active.get(r.student) ?? 0) + 1)
  }
  const proposals = current.map(row => propose(input, row))
  const highest = new Map<string, { gross: number; enrollment: string } | null>()
  for (const line of proposals) {
    if (!line.account) continue
    const top = highest.get(line.account)
    if (top === null) continue
    if (line.status !== 'candidate') highest.set(line.account, null)
    else if (!top || line.scenarioCents > top.gross ||
      (line.scenarioCents === top.gross && line.enrollment < top.enrollment))
      highest.set(line.account, { gross: line.scenarioCents, enrollment: line.enrollment })
  }
  const rows = current.map((row, index) => {
    const line = proposals[index]
    if (line.status !== 'candidate') return line
    const top = highest.get(line.account ?? '')
    const discount = tuitionDiscounts(settings, {
      familyStudents: String(family.get(line.account ?? '')?.size),
      activeEnrollments: String(active.get(line.student)),
      level: line.level.slice(5), lessonMinutes: String(line.minutes), status: 'active',
    }, line.start, line.scenarioCents, {
      additional: top ? top.enrollment !== line.enrollment : undefined, teacher: row.teacher ?? undefined,
    })
    if (!discount) {
      const rules = settings.discounts.filter(rule => (!rule.startsOn || rule.startsOn <= line.start)
        && (!rule.endsOn || rule.endsOn >= line.start))
      const checkTeacher = typeof row.teacher !== 'boolean' && rules.some(rule => rule.tuitionScope === 'teacher')
      const checkAccount = !top && rules.some(rule => rule.tuitionScope === 'additional')
      const reason = checkAccount && checkTeacher ? 'Check teacher status and other subscriptions'
        : checkAccount ? 'Review other subscriptions before ranking tuition'
        : checkTeacher ? 'Verify active teacher status for this student' : 'Check discount eligibility'
      return { account: row.account, student: row.student, enrollment: row.enrollment,
        linked: row.linked, status: 'review' as const, reason }
    }
    return { ...line, ...discount }
  })
  const candidates = rows.filter(r => r.status === 'candidate')
  const subtotal = candidates.reduce((total, r) => total + r.scenarioCents, 0)
  if (!Number.isSafeInteger(subtotal)) throw Error('Invalid tuition subtotal')
  const review: Record<string, number> = {}
  for (const r of rows) if (r.status === 'review') review[r.reason] = (review[r.reason] ?? 0) + 1
  return { summary: { month: input.month, revision: input.revision, endedSubscriptions: ended.length, active: rows.length, candidates: candidates.length,
    missingNativeLinks: rows.filter(r => !r.linked).length, needsServiceLinks: candidates.filter(r => r.needsServiceLink).length,
    assumedSchoolRates: candidates.filter(r => r.assumedSchoolRate).length,
    lessons: candidates.reduce((total, r) => total + r.lessons, 0), candidateSubtotalCents: subtotal,
    discountCents: candidates.reduce((sum, r) => sum + r.discountCents, 0),
    candidateNetCents: candidates.reduce((sum, r) => sum + r.netCents, 0),
    review, amountDue: null }, rows, ended }
}

import { endedBeforeMonth } from './contact-school-cycle'
import { selection } from './school-setup-content'
import { addBillingDays, billingDate, billingScheduleWarnings, previewBillingSchedule, type BillingSchedule } from './academy/academy-billing'
import { auditAgreements } from './contact-agreement-audit'
import { tuitionCycle } from './contact-cycle-simulation'

type Snapshot = Parameters<typeof auditAgreements>[0] & { tenant?: string | null }
type Draft = ReturnType<typeof draftAgreements>['rows'][number]
type Decision = {
  tenant: string; account: string; student: string; enrollment: string
  revision: number; month: string; service: string; minutes: number; level: string; plan: string
  format: string; catalogueCents: number; rateCents: number; overrideEvidence?: string
  continuing: boolean; evidence: string; startsOn: string; anchor: string
  issueDate: string; issueEvidence: string
}

// No dates, agreed rates or payment instructions are inferred from a calendar.
export function draftAgreements(input: Snapshot) {
  const audit = auditAgreements(input)
  const services = new Map(input.services.map(s => [s.id, s.values.name]))
  const plans = new Map(input.plans.map(p => [p.id, p.values.name]))
  const unresolved = new Set(audit.rows.filter((r, i) => !endedBeforeMonth(input.rows[i], input.month) && r.queue !== 'checkAgreement').map(r => r.proposal.account))
  const rows = audit.rows.map((row, index) => {
    const p = row.proposal
    const scope = { tenant: input.tenant ?? null, month: input.month, revision: p.revision,
      account: p.account, student: p.student, enrollment: p.enrollment, format: p.format }
    const reasons = [row.scheduleReason, p.status === 'review' ? p.reason : null].filter(Boolean)
    const serviceName = p.status === 'provisional' ? services.get(p.service) : input.rows[index].title
    if (p.status === 'review' || row.scheduleReason || !p.account) {
      return { ...scope, serviceName, status: row.agreementRecorded ? 'existing' as const : 'review' as const,
        reasons, draft: null }
    }
    const { amountCents, cadence, basis, firstPeriod } = p.catalogueRate
    return { ...scope, serviceName, planName: plans.get(p.plan), status: 'draft' as const,
      accountNeedsReview: unresolved.has(p.account), cadence, basis, firstPeriod,
      needsPlanAssignment: p.needsPlanAssignment, needsServiceLink: p.needsServiceLink,
      assumedSchoolRate: p.assumedSchoolRate,
      draft: { ...scope, service: p.service, plan: p.plan, minutes: p.minutes, level: p.level,
        catalogueCents: amountCents, rateCents: null, overrideEvidence: null, continuing: null,
        startsOn: null, anchor: null, evidence: null, issueDate: null, issueEvidence: null } }
  })
  const drafts = rows.filter(r => r.status === 'draft')
  return { summary: { ...audit.summary, drafts: drafts.length,
    draftsOnIncompleteAccounts: drafts.filter(r => r.accountNeedsReview).length }, rows }
}

const uuid = (value: string) => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
const evidence = (value: unknown) => typeof value === 'string' && !!value.trim()

// Offline validation only. The caller rebuilds drafts from a fresh school snapshot.
export function reviewInitialPeriods(input: Snapshot, decisions: Decision[]) {
  const { rows } = draftAgreements(input)
  const ends = new Map(input.rows.map(r => [r.enrollment, r.endsOn]))
  const byId = new Map<string, Draft>(rows.map(r => [r.enrollment, r]))
  if (!uuid(input.tenant ?? '') || !Array.isArray(decisions) ||
    new Set(decisions.map(d => d.enrollment)).size !== decisions.length) throw Error('Use school record IDs and one decision per subscription')
  return decisions.map(d => {
    const row = byId.get(d.enrollment)
    if (!row?.draft || ![d.tenant,d.account,d.student,d.enrollment].every(uuid)) throw Error('No matching school draft')
    const keys = ['tenant','month','revision','account','student','enrollment','format','service','plan','level','minutes','catalogueCents'] as const
    if (keys.some(key => row.draft[key] !== d[key])) throw Error('Subscription or catalogue changed. Review the current draft.')
    if (d.continuing !== true || !evidence(d.evidence) || !Number.isSafeInteger(d.rateCents) || d.rateCents < 0 ||
        d.rateCents > 999999999 || (d.rateCents !== d.catalogueCents && !evidence(d.overrideEvidence)))
      throw Error('Verify continuation, agreed price and evidence')
    if (![d.anchor,d.startsOn,d.issueDate].every(date => typeof date === 'string' && /^20/.test(date) && billingDate(date))
      || !evidence(d.issueEvidence)) throw Error('Verify service and issue dates')
    const cycle = tuitionCycle(d.anchor,d.startsOn,row.cadence)
    if (!cycle || d.startsOn.slice(0,7) !== input.month.slice(0,7)) throw Error('Check the first service period and original anchor')
    const end = ends.get(d.enrollment)
    if (end && end < addBillingDays(cycle.end, -1)) throw Error('Subscription ends before the service period finishes')
    return { enrollment: d.enrollment, cycle: cycle.cycle, serviceStart: d.startsOn, endExclusive: cycle.end,
      rateCents: d.rateCents, issueDate: d.issueDate, accountNeedsReview: row.accountNeedsReview, amountDue: null }
  })
}

// Use a reviewed account schedule only for the specific subscriptions it
// covers. Keep the original anchor and service start from the agreement.
function scheduledDecisions(input: Snapshot, decisions: (Omit<Decision, 'issueDate' | 'issueEvidence'> & { issueDate?: null; issueEvidence?: null })[],
  schedules: { tenant: string; account: string; revision: number; month: string; evidence: string;
    schedule: BillingSchedule; enrollments: string[] }[]) {
  const assigned = new Map<string, { issueDate: string; issueEvidence: string; end: string }>()
  const selected = new Map(decisions.map(d => [d.enrollment, d]))
  for (const entry of schedules) {
    if (entry.tenant !== input.tenant || entry.month !== input.month || entry.revision !== input.revision ||
        !evidence(entry.evidence) || !Array.isArray(entry.enrollments) || !entry.enrollments.length ||
        !entry.schedule.start.startsWith('20') || entry.schedule.start > input.month)
      throw Error('Check schedule scope and evidence')
    const { schedule, enrollments } = entry
    const months = (Number(input.month.slice(0,4)) - Number(schedule.start.slice(0,4))) * 12 +
      Number(input.month.slice(5,7)) - Number(schedule.start.slice(5,7))
    const invoices = previewBillingSchedule(schedule, enrollments, months + schedule.custom.length + 1)
    if (billingScheduleWarnings(invoices).length) throw Error('Resolve gaps or overlapping scheduled coverage')
    for (const id of enrollments) {
      const decision = selected.get(id)
      if (!decision || decision.account !== entry.account || assigned.has(id))
        throw Error('Check subscription ownership and schedule assignments')
      const matches = invoices.flatMap(invoice => invoice.selections.filter(s => s.subscriptionId === id)
        .flatMap(s => s.ranges.filter(r => r.start === decision.startsOn)
          .map(r => ({ issueDate: invoice.issueDate, issueEvidence: entry.evidence, end: r.end }))))
      if (matches.length !== 1) throw Error('Verify the scheduled service start')
      assigned.set(id, matches[0])
    }
  }
  return decisions.map(d => {
    const match = assigned.get(d.enrollment)
    if (!match || d.issueDate != null || d.issueEvidence != null) throw Error('Missing schedule or conflicting issue instructions')
    return { ...d, ...match }
  })
}

export function reviewScheduledPeriods(...args: Parameters<typeof scheduledDecisions>) {
  const dated = scheduledDecisions(...args)
  return reviewInitialPeriods(args[0], dated).map((period, i) => {
    if (period.endExclusive !== dated[i].end) throw Error('Verify the scheduled service end')
    return period
  })
}

// Prepare one account offline. Existing agreements remain untouched. A future
// writer must independently authorize the actor and recheck the source records.
export function prepareAssignments(input: Snapshot, account: string, decisions: Decision[]) {
  const pending = input.rows.filter(row => row.account === account && !row.terms && !endedBeforeMonth(row, input.month))
  if (!uuid(account) || !pending.length || !Array.isArray(decisions) || decisions.length !== pending.length ||
      decisions.some(d => d.account !== account)) throw Error('Review every unassigned subscription on one account')
  const periods = reviewInitialPeriods(input, decisions)
  const selected = new Map(decisions.map((d, i) => [d.enrollment, { d, period: periods[i] }]))
  const assignments = pending.map(row => {
    const match = selected.get(row.enrollment)
    if (!match) throw Error('Missing subscription decision')
    const { d, period } = match
    const { revision, service, plan, minutes, level, catalogueCents, rateCents, startsOn, anchor, evidence: reference } = d
    const values = input.services.find(s => s.id === service)?.values
    if (!values?.ownPrice || !selection(values.planIds).includes(plan))
      throw Error('Confirm the service price source and link the plan in School Onboarding')
    if (d.overrideEvidence != null && !evidence(d.overrideEvidence)) throw Error('Check individual price evidence')
    const agreement = { revision, service, plan, minutes, level, catalogueCents, rateCents, startsOn, anchor,
      evidence: reference, overrideEvidence: d.overrideEvidence ?? null,
      ...(d.format === 'private' ? {} : { format: d.format }) }
    return { enrollment: row.enrollment, student: row.student, agreement, cycle: period.cycle,
      issueDate: d.issueDate, issueEvidence: d.issueEvidence, endExclusive: period.endExclusive }
  })
  assignments.sort((a,b) => a.enrollment.localeCompare(b.enrollment))
  return { summary: { tenant: input.tenant, account, month: input.month, revision: input.revision,
    assignments: assignments.length, existing: input.rows.filter(r => r.account === account && r.terms).length,
    amountDue: null }, assignments }
}

export function prepareScheduledAssignments(account: string, ...args: Parameters<typeof scheduledDecisions>) {
  const dated = scheduledDecisions(...args)
  const prepared = prepareAssignments(args[0], account, dated)
  const ends = new Map(dated.map(d => [d.enrollment, d.end]))
  if (prepared.assignments.some(a => a.endExclusive !== ends.get(a.enrollment)))
    throw Error('Verify the scheduled service end')
  return prepared
}

import { billingDate } from './academy/academy-billing'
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
  const unresolved = new Set(audit.rows.filter(r => r.queue !== 'checkAgreement').map(r => r.proposal.account))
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
    return { enrollment: d.enrollment, cycle: cycle.cycle, serviceStart: d.startsOn, endExclusive: cycle.end,
      rateCents: d.rateCents, issueDate: d.issueDate, accountNeedsReview: row.accountNeedsReview, amountDue: null }
  })
}

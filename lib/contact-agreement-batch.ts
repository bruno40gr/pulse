import { addBillingMonths, billingDate } from './academy/academy-billing'
import { draftAgreements, prepareAssignments } from './contact-agreement-drafts'
import { tuitionCycle } from './contact-cycle-simulation'
import { endedBeforeMonth } from './contact-school-cycle'

type Snapshot = Parameters<typeof prepareAssignments>[0]
type Decision = Parameters<typeof prepareAssignments>[2][number]
type Review = {
  tenant: string; month: string; revision: number; issueDate: string; issueEvidence: string
  schoolStart?: { tenant: string; revision: number; date: string; evidence: string }
  decisions: (Omit<Decision, 'startsOn' | 'issueDate' | 'issueEvidence' | 'anchor'> & {
    anchor?: string | null; useSchoolStart?: boolean
    startsOn?: null; issueDate?: null; issueEvidence?: null
  })[]
}
const id = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
const evidence = (value: unknown) => typeof value === 'string' && !!value.trim()

// Offline only. The school supplies the issue date. Each reviewed agreement
// must cover the full month on its own cycle or an explicitly approved school start.
export function reviewMonthlyBatch(input: Snapshot, review: Review) {
  if (!id(input.tenant) || review.tenant !== input.tenant || review.month !== input.month ||
      review.revision !== input.revision || typeof review.issueDate !== 'string' ||
      !billingDate(review.issueDate) || !evidence(review.issueEvidence) || !Array.isArray(review.decisions))
    throw Error('Check the school, review month, revision and issue evidence')
  const start = review.schoolStart
  if (start !== undefined && (!start || start.tenant !== input.tenant || start.revision !== input.revision ||
      start.date !== input.month || !evidence(start.evidence)))
    throw Error('Check school cycle start and approval evidence')
  const { rows } = draftAgreements(input)
  const end = addBillingMonths(input.month, 1)
  const byId = new Map(rows.map(r => [r.enrollment, r]))
  const decisions = new Map<string, Decision>()
  for (const d of review.decisions) {
    const row = byId.get(d?.enrollment)
    if (!row?.draft || !id(d.enrollment) || decisions.has(d.enrollment) ||
        d.startsOn != null || d.issueDate != null || d.issueEvidence != null ||
        (['tenant','account','student','month','revision','format','service','plan','level','minutes','catalogueCents'] as const)
          .some(key => d[key] !== row.draft[key]))
      throw Error('Duplicate, conflicting or stale subscription review')
    let anchor = d.anchor ?? ''
    let reference = d.evidence
    if (d.useSchoolStart === true) {
      if (!start || d.anchor != null) throw Error('Missing or conflicting school cycle start')
      anchor = start.date
      // Never turn school approval into evidence that an individual continues.
      if (evidence(reference)) reference = [reference, start.evidence].join('\n')
    }
    decisions.set(d.enrollment, { ...d, anchor, evidence: reference, startsOn: input.month,
      issueDate: review.issueDate, issueEvidence: review.issueEvidence })
  }

  const accounts = new Map<string, Snapshot['rows']>()
  const ended: string[] = [], existing: string[] = [], unassigned: string[] = []
  for (const r of input.rows) {
    if (!id(r.enrollment) || !id(r.student)) throw Error('Use school record IDs')
    if (endedBeforeMonth(r, input.month)) { ended.push(r.enrollment); continue }
    if (r.terms) { existing.push(r.enrollment); continue }
    if (!id(r.account) || !r.account) { unassigned.push(r.enrollment); continue }
    const siblings = accounts.get(r.account) ?? []
    siblings.push(r)
    accounts.set(r.account, siblings)
  }

  const prepared = []
  const held = []
  const reasons: Record<string, number> = {}
  for (const [account, pending] of accounts) {
    const selected: Decision[] = []
    const gaps = []
    for (const r of pending) {
      const row = byId.get(r.enrollment)
      if (!row) throw Error('Missing subscription draft')
      const d = decisions.get(r.enrollment)
      let reason: string
      if (!row.draft) reason = 'Resolve schedule or catalogue'
      else if (row.needsServiceLink || row.assumedSchoolRate) reason = 'Confirm school pricing'
      else if (row.cadence !== 'Monthly') reason = 'Review separate billing cycle'
      else if (!d || d.continuing !== true || !evidence(d.evidence)) reason = 'Confirm continuation and terms'
      else if (!Number.isSafeInteger(d.rateCents) || d.rateCents < 0 || d.rateCents > 999999999 ||
        ((d.rateCents !== d.catalogueCents || d.overrideEvidence != null) && !evidence(d.overrideEvidence)))
        reason = 'Verify individual rate'
      else {
        const cycle = typeof d.anchor === 'string' && /^20/.test(d.anchor) && billingDate(d.anchor)
          ? tuitionCycle(d.anchor, input.month, row.cadence) : null
        if (cycle?.cycleStart === input.month && cycle.end === end) { selected.push(d); continue }
        reason = 'Verify original billing cycle'
      }
      reasons[reason] = (reasons[reason] ?? 0) + 1
      gaps.push({ enrollment: r.enrollment, reason })
    }
    if (gaps.length) {
      held.push({ account, gaps, waiting: selected.map(d => d.enrollment) })
      continue
    }
    prepared.push(prepareAssignments(input, account, selected))
  }
  return { summary: { month: input.month, revision: input.revision, subscriptions: rows.length,
    preparedAccounts: prepared.length, preparedSubscriptions: prepared.reduce((n, p) => n + p.assignments.length, 0),
    heldAccounts: held.length, waitingForAccount: held.reduce((n, h) => n + h.waiting.length, 0),
    ended: ended.length, existing: existing.length, unassigned: unassigned.length,
    reasons, amountDue: null }, prepared, held, ended, existing, unassigned }
}

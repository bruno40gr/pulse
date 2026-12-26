import { schoolTerms } from './contact-school-cycle'

type Snapshot = Parameters<typeof schoolTerms>[0]
type Evidence = Omit<Snapshot['rows'][number], 'complete' | 'lessons'> & {
  series: number; scheduled: number; fullMonth: boolean; durationMismatch: boolean; boundaryMove: boolean
}
type Audit = Omit<Snapshot, 'rows'> & { purpose: 'agreements'; rows: Evidence[] }

function scheduleReview(row: Evidence) {
  if (![row.series, row.scheduled].every(value => Number.isSafeInteger(value) && value >= 0)
    || [row.fullMonth, row.durationMismatch, row.boundaryMove, row.terms, row.linked].some(value => typeof value !== 'boolean')) {
    throw Error('Incomplete agreement evidence')
  }
  if (!row.series) return 'No matching schedule'
  if (row.series !== 1) return 'Multiple schedules'
  if (!row.fullMonth) return 'Check membership dates and calendar range'
  if (!row.scheduled) return 'No confirmed lessons'
  if (row.boundaryMove) return 'Check lessons moved across months'
  if (row.durationMismatch) return 'Check scheduled duration'
  return null
}

function reviewQueue(schedule: boolean, pricing: boolean) {
  if (schedule && pricing) return 'scheduleAndPricing'
  if (schedule) return 'scheduleOnly'
  if (pricing) return 'pricingOnly'
  return 'checkAgreement'
}

function countQueues(items: { schedule: boolean; pricing: boolean }[]) {
  const counts = { scheduleAndPricing: 0, scheduleOnly: 0, pricingOnly: 0, checkAgreement: 0 }
  for (const item of items) counts[reviewQueue(item.schedule, item.pricing)]++
  return counts
}

// Keep schedule evidence separate from billable attendance. A catalogue match
// does not establish continuity, a service period, consent or an agreed rate.
export function auditAgreements(input: Audit) {
  if (input.purpose !== 'agreements') throw Error('Expected an agreement snapshot')
  const terms = schoolTerms({ ...input, rows: input.rows.map(row => ({ ...row, complete: false, lessons: [] })) })
  const accounts = new Map<string, { schedule: boolean; pricing: boolean }>()
  const scheduleReasons: Record<string, number> = {}
  const rows = input.rows.map((row, index) => {
    const proposal = terms.rows[index]
    const reason = scheduleReview(row)
    if (reason) scheduleReasons[reason] = (scheduleReasons[reason] ?? 0) + 1
    const schedule = !!reason
    const pricing = proposal.status === 'review'
    if (row.account) {
      const previous = accounts.get(row.account)
      accounts.set(row.account, { schedule: schedule || !!previous?.schedule, pricing: pricing || !!previous?.pricing })
    }
    return { proposal, scheduleReason: reason, agreementRecorded: row.terms, scheduled: row.scheduled,
      queue: reviewQueue(schedule, pricing) }
  })
  return { summary: {
    month: input.month, revision: input.revision, subscriptions: rows.length, accounts: accounts.size,
    missingAccount: rows.filter(r => !r.proposal.account).length,
    missingNativeLinks: terms.summary.missingNativeLinks,
    missingPlanAssignments: input.rows.filter(r => !r.plan?.trim()).length,
    recordedAgreements: rows.filter(r => r.agreementRecorded).length,
    provisionalRates: terms.summary.provisional, pricingReasons: terms.summary.review, scheduleReasons,
    subscriptionReview: countQueues(rows.map(r => ({ schedule: !!r.scheduleReason, pricing: r.proposal.status === 'review' }))),
    accountReview: countQueues([...accounts.values()]), amountDue: null,
  }, rows }
}

// Diagnostic only. A similar name or another lesson on the account never
// transfers calendar membership, ends a subscription or establishes a rate.
type GapEvidence = {
  studentStatus: string | null; hasSlot: boolean; directLink: boolean; rosterLink: boolean
  identityConflict: boolean; sameNameOnAccount: boolean
}
export function scheduleGaps(input: Omit<Audit, 'rows'> & { rows: (Evidence & { scheduleGap?: GapEvidence })[] }) {
  const audit = auditAgreements(input)
  const normalize = (value: string | null) => value?.trim().toLowerCase()
  const rows = input.rows.flatMap(row => {
    if (row.series !== 0) return []
    const gap = row.scheduleGap
    if (!gap || [gap.hasSlot, gap.directLink, gap.rosterLink, gap.identityConflict, gap.sameNameOnAccount]
      .some(v => typeof v !== 'boolean')) throw Error('Refresh the agreement snapshot for schedule evidence')
    const peers = input.rows.filter(p => p.enrollment !== row.enrollment && p.student === row.student &&
      p.account === row.account && p.format === row.format && normalize(row.title) && normalize(row.title) === normalize(p.title))
    return [{ account: row.account, student: row.student, enrollment: row.enrollment, title: row.title,
      format: row.format, ...gap, related: peers.map(p => ({ enrollment: p.enrollment, series: p.series })) }]
  })
  const accounts = new Set(rows.map(r => r.account).filter(Boolean))
  return { summary: { month: input.month, revision: input.revision, reviewed: audit.summary.subscriptions,
    missingSchedules: rows.length, affectedAccounts: accounts.size,
    otherSubscriptionsOnAffectedAccounts: input.rows.filter(r => r.series > 0 && accounts.has(r.account)).length,
    withSimilarSubscription: rows.filter(r => r.related.length).length,
    withCalendarReference: rows.filter(r => r.directLink || r.rosterLink || r.identityConflict).length,
    amountDue: null }, rows }
}

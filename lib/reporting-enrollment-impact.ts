import type { IncomeReportResult, IncomeTransactionRow } from './reporting-income'
import { buildTuitionReport, type TuitionSourceSubscription } from './reporting-tuition'

export type EnrollmentLink = {
  tenantId: string
  accountId: string
  invoiceId: string
  claimId: string
  enrollmentId: string
}

const key = (...ids: string[]) => JSON.stringify(ids)
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', signDisplay: 'exceptZero' })
const signed = (cents: number) => money.format(cents / 100)

function direction(cents: number) {
  if (!cents) return 'held steady'
  return (cents > 0 ? 'rose' : 'fell') + ' by ' + usd.format(Math.abs(cents) / 100)
}

export function enrollmentReceipts(tenant: string, links: readonly EnrollmentLink[] = []) {
  const claims = new Map<string, string | null>()
  for (const link of links) {
    if (link.tenantId !== tenant || !link.claimId || !link.invoiceId || !link.accountId || !link.enrollmentId) continue
    const id = key(link.accountId, link.invoiceId, link.claimId)
    claims.set(id, claims.has(id) ? null : link.enrollmentId)
  }
  const cents = new Map<string, number>()
  return {
    cents,
    record(tx: IncomeTransactionRow, line: IncomeTransactionRow['allocations'][number], baseline: boolean) {
      if (!tx.invoiceId || line.category !== 'tuition' || !line.id.startsWith(tx.id + ':')) return
      const claim = line.id.slice(tx.id.length + 1)
      const enrollment = claims.get(key(tx.accountId, tx.invoiceId, claim))
      if (!enrollment) return
      const id = key(tx.accountId, enrollment)
      cents.set(id, (cents.get(id) ?? 0) + (baseline ? -line.amountCents : line.amountCents))
    },
  }
}

const labels = {
  started: 'New enrollments',
  ended: 'Withdrawals',
  paused: 'Pauses',
  returned: 'Returns',
  'price-changed': 'Rate changes',
}

export function enrollmentImpact(
  income: IncomeReportResult,
  subscriptions: readonly TuitionSourceSubscription[] | undefined,
  receipts: Map<string, number>,
) {
  const { comparison, period, filters, tenantId } = income
  const from = comparison?.to
  const to = period.to < period.today ? period.to : period.today
  if (!from || from >= period.from || to < period.from) {
    return { note: 'Choose an earlier, non-overlapping comparison period for enrollment changes.' }
  }
  if (filters.category && filters.category !== 'tuition') {
    return { note: 'The selected category excludes tuition.' }
  }
  if (!subscriptions?.some(s => s.tenantId === tenantId)) return { note: 'Enrollment history is unavailable.' }
  // Compare the two closing snapshots so a first-of-month start counts once.
  const tuition = buildTuitionReport(subscriptions, {
    tenantId, period: { preset: 'custom', from, to }, today: period.today, timeZone: period.timeZone,
    filters: { instructor: filters.instructor },
  })
  if (!tuition.rows.some(row => !row.historyIncomplete && row.movement !== 'scheduled-future')) {
    return { note: 'No verified enrollment history matches these dates and filters.', incompleteData: tuition.incompleteData }
  }
  const scope = tuition.summary.incompleteHistoryCount > 0
    ? 'Among verified enrollments' : filters.instructor ? 'For the selected instructor' : 'Schoolwide'
  const rec = tuition.summary.reconciliation
  const groups = new Map<string, { count: number; monthly: number; cash: number; linked: boolean }>()
  for (const row of tuition.rows) {
    if (row.historyIncomplete || !Object.hasOwn(labels, row.movement)) continue
    if (row.movement === 'paused' && row.openingStatus !== 'active') continue
    if (row.movement === 'ended' && row.openingStatus !== 'active') continue
    const label = labels[row.movement as keyof typeof labels]
    const group = groups.get(label) ?? { count: 0, monthly: 0, cash: 0, linked: false }
    group.count++
    group.monthly += row.netChangeCents ?? 0
    const cash = row.accountId ? receipts.get(key(row.accountId, row.enrollmentId)) : undefined
    if (cash !== undefined) {
      group.linked = true
      group.cash += cash
    }
    groups.set(label, group)
  }
  const entries = [...groups.entries()].sort((a, b) => Math.abs(b[1].monthly) - Math.abs(a[1].monthly))
  if (entries.reduce((sum, [, g]) => sum + g.monthly, 0) !== rec.netMonthlyChangeCents) {
    return { note: 'Enrollment changes could not be reconciled with Tuition.' }
  }
  const metrics = entries.map(([name, g]) => ({ label: name + ' (' + g.count + ')', value: signed(g.monthly) + '/mo' }))
  const linked = entries.filter(([, group]) => group.linked)
  const delta = income.summary.netCollected.deltaCents
  const monthly = 'monthly tuition ' + direction(rec.netMonthlyChangeCents)
  const note = [scope + ', ' + monthly + ' between ' + from + ' and ' + to + '.']
  if (linked.length && delta != null) {
    const linkedDelta = linked.reduce((sum, [, group]) => sum + group.cash, 0)
    note.push('Payments linked to these enrollments ' + direction(linkedDelta) + '.')
    let rest = delta
    for (const [name, group] of linked) {
      metrics.push({ label: 'Collected · ' + name, value: signed(group.cash) })
      rest -= group.cash
    }
    if (rest) metrics.push({ label: 'Other collections', value: signed(rest) })
  } else if (entries.length) {
    note.push('No matching invoice links were available for these changes.')
  }
  return { note: note.join(' '), metrics, incompleteData: tuition.incompleteData }
}

import {
  invoiceDisplayStatus,
  isReceipt,
  isRecordedPayment,
  remaining,
  transactionStatus,
  type BillingTransaction,
  type Charge,
} from './contact-billing'
import {
  buildReportCsv,
  daysBetweenIsoDays,
  isIsoDay,
  resolveReportPeriod,
  toSchoolLocalDay,
  type ReportPeriodSpec,
  type ResolvedReportPeriod,
} from './reporting-contract'
import type { CustomKpiCardConfig, ReportKpiMetricDefinition, ReportKpiPreset } from './reporting-kpi-cards'

export type AgingBucketKey = 'not-due' | '1-30' | '31-60' | '61-90' | '91+' | 'unknown'

export type PaymentsQuickFilter = 'open' | 'overdue' | 'failed' | 'resolved' | 'all'

export type AutopayMethodState = 'active' | 'expired' | 'invalid' | 'missing-required' | 'not-required'

export type PaymentsAccountHolder = {
  id: string
  name: string
  isPrimary?: boolean
}

export type PaymentsStudent = {
  id: string
  personId?: string | null
  name: string
}

export type PaymentsSortKey = 'oldestDue' | 'overdue' | 'outstanding' | 'holderName'

export type PaymentsPaymentMethod = {
  id: string
  payerId: string
  label: string
  status?: 'Active' | 'Expired' | 'Invalid'
}

export type PaymentsSourceAccount = {
  tenantId: string
  accountId: string
  /** Saved fallback account name when no explicit holder person row is linked. */
  accountName: string
  holders: PaymentsAccountHolder[]
  students: PaymentsStudent[]
  charges: Charge[]
  transactions: BillingTransaction[]
  paymentMethods?: PaymentsPaymentMethod[]
  requiresAutopay?: boolean
  balancesVerified?: boolean
  source?: 'native' | 'opus1'
}

export type PaymentsFilters = {
  show?: PaymentsQuickFilter
  bucket?: AgingBucketKey | ''
  method?: string
  payer?: string
  outcome?: string
  search?: string
}

export type PaymentsTransactionSummary = {
  id: string
  invoiceId: string
  date: string
  cents: number
  method: string
  payer: string | null
  status: string
  failureReason: string | null
  isRefundOrReversal: boolean
  cashReturnVerified?: false
}

export type PaymentsInvoiceDetail = {
  id: string
  reference: string
  description: string
  due: string | null
  daysOverdue: number | null
  bucket: AgingBucketKey
  totalCents: number | null
  paidCents: number
  remainingCents: number | null
  status: string
  studentName: string | null
}

export type PaymentsFailedAttemptDetail = {
  transactionId: string
  invoiceId: string
  date: string
  cents: number
  method: string
  payer: string | null
  reason: string
  resolved: boolean
  resolutionKind: 'unresolved' | 'settled' | 'voided'
  settledByOtherPayer: boolean
  invoiceRemainingCents: number | null
}

export type PaymentsReportRow = {
  accountId: string
  /** Contacts account-holder hierarchy: primary holder name, never "[Lastname] Household". */
  holderName: string
  holderPersonId: string | null
  coHolders: { id: string; name: string }[]
  students: { id: string; name: string }[]
  totalOutstandingCents: number | null
  overdueCents: number | null
  notYetDueCents: number | null
  oldestDue: string | null
  daysOverdue: number | null
  primaryBucket: AgingBucketKey | null
  aging: Record<AgingBucketKey, number>
  hasUnknownDueDate: boolean
  balanceUnavailable: boolean
  lastSuccessfulPayment: PaymentsTransactionSummary | null
  latestAttempt: PaymentsTransactionSummary | null
  latestTransaction: PaymentsTransactionSummary | null
  status: 'Failed' | 'Overdue' | 'Due today' | 'Open' | 'Paid' | 'Voided' | 'Unavailable'
  statusTone: 'error' | 'warning' | 'success' | 'neutral'
  failureReason: string | null
  unresolvedFailedCount: number
  resolvedFailedCount: number
  autopayState: AutopayMethodState
  autopayLabel: string
  openInvoices: PaymentsInvoiceDetail[]
  failedAttempts: PaymentsFailedAttemptDetail[]
  recentTransactions: PaymentsTransactionSummary[]
}

export type PaymentsReportSummary = {
  overdueCents: number
  totalOutstandingCents: number
  unresolvedFailedCount: number
  failedAccountCount: number
  failedInvoiceCount: number
  agingTotals: Record<AgingBucketKey, number>
  agingAccountCounts: Record<AgingBucketKey, number>
  unverifiedAccountCount: number
  unknownDueDateCount: number
}

export type PaymentsReportResult = {
  tenantId: string
  period: ResolvedReportPeriod
  filters: Required<PaymentsFilters>
  summary: PaymentsReportSummary
  rows: PaymentsReportRow[]
  incompleteData: string[]
}

export const PAYMENTS_KPI_CATALOG: readonly ReportKpiMetricDefinition[] = [
  { id: 'overdue', defaultLabel: 'Overdue', format: 'currency', emphasis: 'error', allowedFilterKeys: ['bucket', 'autopayState'] },
  { id: 'totalOutstanding', defaultLabel: 'Total outstanding', format: 'currency', allowedFilterKeys: ['bucket', 'autopayState'] },
  { id: 'failedPayments', defaultLabel: 'Failed payments', format: 'count', emphasis: 'error', allowedFilterKeys: ['autopayState'] },
  { id: 'notYetDue', defaultLabel: 'Not yet due', format: 'currency', allowedFilterKeys: ['autopayState'] },
  { id: 'overdueAccounts', defaultLabel: 'Overdue accounts', format: 'count', emphasis: 'error', allowedFilterKeys: ['bucket', 'autopayState'] },
  { id: 'openAccounts', defaultLabel: 'Accounts with balance', format: 'count', allowedFilterKeys: ['autopayState'] },
  { id: 'autopayAttention', defaultLabel: 'Autopay attention needed', format: 'count', emphasis: 'error', allowedFilterKeys: ['autopayState'] },
  { id: 'resolvedFailedPayments', defaultLabel: 'Resolved failed payments', format: 'count', emphasis: 'success' },
]

export const PAYMENTS_DEFAULT_KPI_CARDS: CustomKpiCardConfig[] = [
  { id: 'payments-slot-1', metricId: 'overdue', label: 'Overdue' },
  { id: 'payments-slot-2', metricId: 'totalOutstanding', label: 'Total outstanding' },
  { id: 'payments-slot-3', metricId: 'failedPayments', label: 'Failed payments' },
]

export const PAYMENTS_KPI_PRESETS: readonly ReportKpiPreset[] = [
  { id: 'payments-slot-1', metricId: 'overdue', label: 'Overdue', description: 'Total past-due balance across matching accounts' },
  { id: 'payments-slot-2', metricId: 'totalOutstanding', label: 'Total outstanding', description: 'All unpaid balances, overdue and upcoming' },
  { id: 'payments-slot-3', metricId: 'failedPayments', label: 'Failed payments', description: 'Unresolved failed payment attempts' },
  { id: 'payments-preset-91plus', metricId: 'overdue', label: 'Overdue 90+ days', filterKey: 'bucket', filterValue: '91+', description: 'Balances past due more than 90 days' },
  { id: 'payments-preset-overdue-accounts', metricId: 'overdueAccounts', label: 'Overdue accounts', description: 'Accounts with a past-due balance' },
  { id: 'payments-preset-autopay', metricId: 'autopayAttention', label: 'Autopay attention', description: 'Accounts with an expired, invalid, or missing card' },
]

const VALID_AGING_BUCKETS = new Set<AgingBucketKey>(['not-due', '1-30', '31-60', '61-90', '91+', 'unknown'])
const OVERDUE_AGING_BUCKETS = new Set<AgingBucketKey>(['1-30', '31-60', '61-90', '91+'])

/**
 * Evaluates a customizable Payments KPI card over the full filtered result set before pagination.
 */
export function evaluatePaymentsKpiValue(
  rows: readonly PaymentsReportRow[],
  card: CustomKpiCardConfig,
): number | null {
  const bucketFilter = card.filterKey === 'bucket' && card.filterValue && VALID_AGING_BUCKETS.has(card.filterValue as AgingBucketKey)
    ? (card.filterValue as AgingBucketKey)
    : null
  const autopayFilter = card.filterKey === 'autopayState' && card.filterValue
    ? card.filterValue
    : null

  const scoped = autopayFilter
    ? rows.filter(row => row.autopayState === autopayFilter)
    : rows

  switch (card.metricId) {
    case 'overdue': {
      let total = 0
      for (const row of scoped) {
        if (row.balanceUnavailable) continue
        if (bucketFilter) {
          if (OVERDUE_AGING_BUCKETS.has(bucketFilter)) {
            total += row.aging[bucketFilter]
          }
        } else {
          total += row.overdueCents ?? 0
        }
      }
      return total
    }
    case 'totalOutstanding': {
      let total = 0
      for (const row of scoped) {
        if (row.balanceUnavailable) continue
        if (bucketFilter) {
          total += row.aging[bucketFilter]
        } else {
          total += row.totalOutstandingCents ?? 0
        }
      }
      return total
    }
    case 'failedPayments':
      return scoped.filter(row => row.unresolvedFailedCount > 0).length
    case 'notYetDue': {
      let total = 0
      for (const row of scoped) {
        if (!row.balanceUnavailable) total += row.notYetDueCents ?? 0
      }
      return total
    }
    case 'overdueAccounts': {
      let count = 0
      for (const row of scoped) {
        if (row.balanceUnavailable) continue
        if (bucketFilter) {
          if (OVERDUE_AGING_BUCKETS.has(bucketFilter) && row.aging[bucketFilter] > 0) count += 1
        } else if ((row.overdueCents ?? 0) > 0) {
          count += 1
        }
      }
      return count
    }
    case 'openAccounts':
      return scoped.filter(row => !row.balanceUnavailable && (row.totalOutstandingCents ?? 0) > 0).length
    case 'autopayAttention':
      return scoped.filter(row =>
        row.autopayState === 'expired' || row.autopayState === 'invalid' || row.autopayState === 'missing-required',
      ).length
    case 'resolvedFailedPayments':
      return scoped.filter(row => row.resolvedFailedCount > 0).length
    default:
      return null
  }
}

function emptyAging(): Record<AgingBucketKey, number> {
  return { 'not-due': 0, '1-30': 0, '31-60': 0, '61-90': 0, '91+': 0, unknown: 0 }
}

export function classifyDueDateBucket(due: string | null | undefined, today: string): { bucket: AgingBucketKey; daysOverdue: number | null } {
  if (!due || !isIsoDay(due) || !isIsoDay(today)) return { bucket: 'unknown', daysOverdue: null }
  const diff = daysBetweenIsoDays(due, today)
  if (diff === null) return { bucket: 'unknown', daysOverdue: null }
  // An invoice due today is not overdue.
  if (diff <= 0) return { bucket: 'not-due', daysOverdue: 0 }
  if (diff <= 30) return { bucket: '1-30', daysOverdue: diff }
  if (diff <= 60) return { bucket: '31-60', daysOverdue: diff }
  if (diff <= 90) return { bucket: '61-90', daysOverdue: diff }
  return { bucket: '91+', daysOverdue: diff }
}

function methodLabel(tx: BillingTransaction): string {
  if (tx.cashHistory?.kind === 'reversal') return 'Cash payment reversed'
  if (tx.method && tx.method.trim()) return tx.method.trim()
  return tx.source === 'opus1' ? 'Unavailable' : 'Cash'
}

function summarizeTransaction(tx: BillingTransaction, timeZone: string): PaymentsTransactionSummary {
  const status = transactionStatus(tx)
  const localDay = toSchoolLocalDay(tx.date, timeZone) ?? tx.date
  const isRefundOrReversal = Boolean(tx.cashHistory) || Boolean(tx.recordedReturn) ||
    status === 'Refunded' || status === 'Partially refunded' || status === 'Reversed'
  return {
    id: tx.id,
    invoiceId: tx.charge,
    date: localDay,
    cents: tx.cents,
    method: methodLabel(tx),
    payer: tx.payer?.trim() || null,
    status,
    failureReason: status === 'Failed' ? (tx.failureReason || 'Payment failed') : null,
    isRefundOrReversal,
    ...(tx.cashHistory?.kind === 'reversal' ? { cashReturnVerified: false as const } : {}),
  }
}

function resolveAutopayState(account: PaymentsSourceAccount): { state: AutopayMethodState; label: string } {
  const methods = account.paymentMethods ?? []
  const requires = Boolean(account.requiresAutopay)
  if (methods.some(m => m.status === 'Expired')) {
    return requires
      ? { state: 'expired', label: 'Card expired' }
      : { state: 'not-required', label: 'No autopay required' }
  }
  if (methods.some(m => m.status === 'Invalid')) {
    return requires
      ? { state: 'invalid', label: 'Card invalid' }
      : { state: 'not-required', label: 'No autopay required' }
  }
  if (methods.length > 0) {
    return { state: 'active', label: 'Active' }
  }
  if (requires) {
    return { state: 'missing-required', label: 'No card on file' }
  }
  return { state: 'not-required', label: 'No card on file' }
}

function resolveAccountHierarchy(account: PaymentsSourceAccount): {
  holderName: string
  holderPersonId: string | null
  coHolders: { id: string; name: string }[]
  students: { id: string; name: string }[]
} {
  const validHolders = account.holders.filter(h => h.name && h.name.trim())
  const primary = validHolders.find(h => h.isPrimary) ?? validHolders[0] ?? null
  const holderName = primary ? primary.name.trim() : (account.accountName.trim() || 'Account holder')
  const holderPersonId = primary ? primary.id : null
  const holderIds = new Set(validHolders.map(h => h.id))
  const coHolders = validHolders
    .filter(h => !primary || h.id !== primary.id)
    .map(h => ({ id: h.id, name: h.name.trim() }))
  const students = account.students
    .filter(s => s.name && s.name.trim() && !holderIds.has(s.id) && !(s.personId && holderIds.has(s.personId)))
    .map(s => ({ id: s.id, name: s.name.trim() }))
  return { holderName, holderPersonId, coHolders, students }
}

function sortByDateDesc<T extends { date: string; id: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
}

export function buildPaymentsReport(
  accounts: readonly PaymentsSourceAccount[],
  options: {
    tenantId: string
    period?: ReportPeriodSpec
    filters?: PaymentsFilters
    sort?: { key: PaymentsSortKey; direction: 'asc' | 'desc' }
    now?: Date
    today?: string
    timeZone?: string | null
  },
): PaymentsReportResult {
  const period = resolveReportPeriod(options.period ?? { preset: 'last-30-days' }, {
    now: options.now,
    today: options.today,
    timeZone: options.timeZone,
  })
  const filters: Required<PaymentsFilters> = {
    show: options.filters?.show ?? 'open',
    bucket: options.filters?.bucket ?? '',
    method: (options.filters?.method ?? '').trim(),
    payer: (options.filters?.payer ?? '').trim(),
    outcome: (options.filters?.outcome ?? '').trim(),
    search: (options.filters?.search ?? '').trim(),
  }

  // Deduplicate shared invoices across the school so no shared bill is counted twice.
  const countedInvoices = new Set<string>()
  const incompleteData: string[] = []
  let unverifiedAccountCount = 0
  let unknownDueDateCount = 0

  const allRows: PaymentsReportRow[] = []

  for (const account of accounts) {
    if (account.tenantId !== options.tenantId) continue

    const hierarchy = resolveAccountHierarchy(account)
    const studentMap = new Map(account.students.map(s => [s.id, s.name]))
    const chargesById = new Map<string, Charge>()
    const uniqueCharges: Charge[] = []
    for (const charge of account.charges) {
      if (!charge.id || countedInvoices.has(charge.id)) continue
      countedInvoices.add(charge.id)
      chargesById.set(charge.id, charge)
      uniqueCharges.push(charge)
    }

    const aging = emptyAging()
    let totalOutstandingCents = 0
    let overdueCents = 0
    let notYetDueCents = 0
    let balanceUnavailable = account.balancesVerified === false
    let hasUnknownDueDate = false
    let oldestDue: string | null = null
    let maxDaysOverdue: number | null = null
    const openInvoices: PaymentsInvoiceDetail[] = []

    for (const charge of uniqueCharges) {
      if (charge.draft || charge.sourceStatus === 'Voided') continue
      const owed = remaining(charge)
      if (owed === null) {
        balanceUnavailable = true
        const { bucket, daysOverdue } = classifyDueDateBucket(charge.due, period.today)
        if (bucket === 'unknown') hasUnknownDueDate = true
        openInvoices.push({
          id: charge.id,
          reference: charge.reference || charge.id.slice(0, 8).toUpperCase(),
          description: charge.description,
          due: isIsoDay(charge.due) ? charge.due : null,
          daysOverdue,
          bucket,
          totalCents: charge.totalUnavailable ? null : charge.cents - charge.credit - (charge.discount ?? 0),
          paidCents: charge.paid,
          remainingCents: null,
          status: invoiceDisplayStatus(charge, period.today),
          studentName: charge.student ? (studentMap.get(charge.student) ?? null) : null,
        })
        continue
      }
      if (owed <= 0) continue

      const { bucket, daysOverdue } = classifyDueDateBucket(charge.due, period.today)
      totalOutstandingCents += owed
      aging[bucket] += owed

      if (bucket === 'not-due') {
        notYetDueCents += owed
      } else if (bucket === 'unknown') {
        hasUnknownDueDate = true
      } else {
        overdueCents += owed
        if (daysOverdue !== null && (maxDaysOverdue === null || daysOverdue > maxDaysOverdue)) {
          maxDaysOverdue = daysOverdue
        }
      }

      if (isIsoDay(charge.due)) {
        if (oldestDue === null || charge.due < oldestDue) oldestDue = charge.due
      }

      openInvoices.push({
        id: charge.id,
        reference: charge.reference || charge.id.slice(0, 8).toUpperCase(),
        description: charge.description,
        due: isIsoDay(charge.due) ? charge.due : null,
        daysOverdue,
        bucket,
        totalCents: charge.totalUnavailable ? null : charge.cents - charge.credit - (charge.discount ?? 0),
        paidCents: charge.paid,
        remainingCents: owed,
        status: invoiceDisplayStatus(charge, period.today),
        studentName: charge.student ? (studentMap.get(charge.student) ?? null) : null,
      })
    }

    openInvoices.sort((a, b) => {
      if (a.due && b.due) return a.due.localeCompare(b.due) || a.id.localeCompare(b.id)
      if (a.due) return -1
      if (b.due) return 1
      return a.id.localeCompare(b.id)
    })

    const allTransactions = sortByDateDesc(
      account.transactions.map(tx => summarizeTransaction(tx, period.timeZone)),
    )
    const txById = new Map(account.transactions.map(tx => [tx.id, tx]))

    // Last successful payment across all recorded history (failures/reversals excluded).
    const successfulPayments = allTransactions.filter(tx => {
      const raw = txById.get(tx.id)
      return raw ? (isReceipt(raw) || isRecordedPayment(raw)) : false
    })
    const lastSuccessfulPayment = successfulPayments[0] ?? null
    const latestTransaction = allTransactions[0] ?? null

    // Failed attempts + resolution against the exact target invoice.
    const failedAttempts: PaymentsFailedAttemptDetail[] = []
    for (const tx of allTransactions) {
      if (tx.status !== 'Failed') continue
      const targetInvoice = chargesById.get(tx.invoiceId)
      if (!targetInvoice) {
        // Unknown invoice link remains unresolved for review.
        failedAttempts.push({
          transactionId: tx.id,
          invoiceId: tx.invoiceId,
          date: tx.date,
          cents: tx.cents,
          method: tx.method,
          payer: tx.payer,
          reason: tx.failureReason ?? 'Payment failed',
          resolved: false,
          resolutionKind: 'unresolved',
          settledByOtherPayer: false,
          invoiceRemainingCents: null,
        })
        continue
      }
      if (targetInvoice.sourceStatus === 'Voided') {
        failedAttempts.push({
          transactionId: tx.id,
          invoiceId: tx.invoiceId,
          date: tx.date,
          cents: tx.cents,
          method: tx.method,
          payer: tx.payer,
          reason: tx.failureReason ?? 'Payment failed',
          resolved: true,
          resolutionKind: 'voided',
          settledByOtherPayer: false,
          invoiceRemainingCents: 0,
        })
        continue
      }
      const invRem = remaining(targetInvoice)
      const isSettled = invRem === 0
      const settlingPayment = isSettled
        ? successfulPayments.find(p => p.invoiceId === tx.invoiceId)
        : null
      const settledByOtherPayer = Boolean(
        isSettled && settlingPayment && tx.payer && settlingPayment.payer && settlingPayment.payer !== tx.payer,
      )
      failedAttempts.push({
        transactionId: tx.id,
        invoiceId: tx.invoiceId,
        date: tx.date,
        cents: tx.cents,
        method: tx.method,
        payer: tx.payer,
        reason: tx.failureReason ?? 'Payment failed',
        resolved: isSettled,
        resolutionKind: isSettled ? 'settled' : 'unresolved',
        settledByOtherPayer,
        invoiceRemainingCents: invRem,
      })
    }

    const unresolvedFailed = failedAttempts.filter(f => !f.resolved)
    const resolvedFailed = failedAttempts.filter(f => f.resolved)
    const latestAttempt = allTransactions.find(tx => tx.status === 'Failed') ?? null
    const autopay = resolveAutopayState(account)

    // Determine primary aging bucket (oldest overdue first).
    let primaryBucket: AgingBucketKey | null = null
    const bucketOrder: AgingBucketKey[] = ['91+', '61-90', '31-60', '1-30', 'unknown', 'not-due']
    for (const key of bucketOrder) {
      if (aging[key] > 0) {
        primaryBucket = key
        break
      }
    }
    if (primaryBucket === null && hasUnknownDueDate) primaryBucket = 'unknown'

    // Single concise status badge + dedicated non-duplicated failure reason.
    let status: PaymentsReportRow['status'] = 'Paid'
    let statusTone: PaymentsReportRow['statusTone'] = 'success'
    if (unresolvedFailed.length > 0) {
      status = 'Failed'
      statusTone = 'error'
    } else if (balanceUnavailable) {
      status = 'Unavailable'
      statusTone = 'warning'
    } else if (overdueCents > 0) {
      status = 'Overdue'
      statusTone = 'warning'
    } else if (totalOutstandingCents > 0) {
      const dueToday = openInvoices.some(inv => inv.due === period.today)
      status = dueToday ? 'Due today' : 'Open'
      statusTone = 'neutral'
    } else if (resolvedFailed.length > 0 && resolvedFailed[0].resolutionKind === 'voided') {
      status = 'Voided'
      statusTone = 'neutral'
    }

    const failureReason = unresolvedFailed[0]?.reason ?? (resolvedFailed[0]?.reason ?? null)

    if (balanceUnavailable) unverifiedAccountCount += 1
    if (hasUnknownDueDate) unknownDueDateCount += 1

    allRows.push({
      accountId: account.accountId,
      holderName: hierarchy.holderName,
      holderPersonId: hierarchy.holderPersonId,
      coHolders: hierarchy.coHolders,
      students: hierarchy.students,
      totalOutstandingCents: balanceUnavailable ? null : totalOutstandingCents,
      overdueCents: balanceUnavailable ? null : (hasUnknownDueDate && overdueCents === 0 ? null : overdueCents),
      notYetDueCents: balanceUnavailable ? null : notYetDueCents,
      oldestDue,
      daysOverdue: maxDaysOverdue,
      primaryBucket,
      aging,
      hasUnknownDueDate,
      balanceUnavailable,
      lastSuccessfulPayment,
      latestAttempt,
      latestTransaction,
      status,
      statusTone,
      failureReason,
      unresolvedFailedCount: unresolvedFailed.length,
      resolvedFailedCount: resolvedFailed.length,
      autopayState: autopay.state,
      autopayLabel: autopay.label,
      openInvoices,
      failedAttempts,
      recentTransactions: allTransactions.slice(0, 12),
    })
  }

  // Apply user filters without hiding older overdue debt when a transaction period is selected.
  const filteredRows = allRows.filter(row => {
    const hasOpenBalance = row.balanceUnavailable || (row.totalOutstandingCents ?? 0) > 0
    const hasOverdueBalance = (row.overdueCents ?? 0) > 0
    const hasPeriodTransaction = row.recentTransactions.some(tx => tx.date >= period.from && tx.date <= period.to)

    if (filters.show === 'open' && !hasOpenBalance && row.unresolvedFailedCount === 0) return false
    if (filters.show === 'overdue' && !hasOverdueBalance) return false
    if (filters.show === 'failed' && row.unresolvedFailedCount === 0) return false
    if (filters.show === 'resolved' && row.resolvedFailedCount === 0) return false

    if (filters.bucket) {
      if (filters.bucket === 'unknown') {
        if (!row.hasUnknownDueDate) return false
      } else if (row.aging[filters.bucket] <= 0) {
        return false
      }
    }

    if (filters.method) {
      const m = filters.method.toLowerCase()
      const matchesTx = row.recentTransactions.some(tx => tx.method.toLowerCase() === m)
      if (!matchesTx) return false
    }

    if (filters.payer) {
      const p = filters.payer.toLowerCase()
      const matchesHolder = row.holderName.toLowerCase().includes(p) ||
        row.coHolders.some(h => h.name.toLowerCase().includes(p)) ||
        row.recentTransactions.some(tx => (tx.payer ?? '').toLowerCase().includes(p))
      if (!matchesHolder) return false
    }

    if (filters.outcome) {
      const o = filters.outcome.toLowerCase()
      const matchesOutcome = row.recentTransactions.some(tx =>
        tx.date >= period.from && tx.date <= period.to && tx.status.toLowerCase() === o,
      )
      // Keep older overdue debt visible even when filtering transactions by period/outcome.
      if (!matchesOutcome && !hasOverdueBalance) return false
    }

    // If user chose 'all' with an explicit custom range, keep accounts with activity in range OR open debt.
    if (filters.show === 'all' && period.preset === 'custom' && !hasOpenBalance && !hasPeriodTransaction) {
      return false
    }

    if (filters.search) {
      const q = filters.search.toLowerCase()
      const haystack = [
        row.holderName,
        ...row.coHolders.map(h => h.name),
        ...row.students.map(s => s.name),
        row.failureReason ?? '',
        ...row.openInvoices.map(i => `${i.reference} ${i.description}`),
      ].join(' ').toLowerCase()
      if (!haystack.includes(q)) return false
    }

    return true
  })

  // Apply explicit sort across the full result set before pagination; default to oldest unpaid debt first.
  const sortSpec = options.sort
  filteredRows.sort((a, b) => {
    if (sortSpec) {
      const dir = sortSpec.direction === 'asc' ? 1 : -1
      if (sortSpec.key === 'holderName') {
        const cmp = a.holderName.localeCompare(b.holderName)
        if (cmp !== 0) return cmp * dir
      } else if (sortSpec.key === 'overdue') {
        const diff = (a.overdueCents ?? -1) - (b.overdueCents ?? -1)
        if (diff !== 0) return diff * dir
      } else if (sortSpec.key === 'outstanding') {
        const diff = (a.totalOutstandingCents ?? -1) - (b.totalOutstandingCents ?? -1)
        if (diff !== 0) return diff * dir
      } else if (sortSpec.key === 'oldestDue') {
        const aDue = a.oldestDue ?? '9999-99-99'
        const bDue = b.oldestDue ?? '9999-99-99'
        const cmp = aDue.localeCompare(bDue)
        if (cmp !== 0) return cmp * dir
      }
    }
    const aDays = a.daysOverdue ?? -1
    const bDays = b.daysOverdue ?? -1
    if (aDays !== bDays) return bDays - aDays
    const aOverdue = a.overdueCents ?? -1
    const bOverdue = b.overdueCents ?? -1
    if (aOverdue !== bOverdue) return bOverdue - aOverdue
    return a.holderName.localeCompare(b.holderName)
  })

  // Compute full-set summary across ALL filtered rows regardless of pagination.
  const agingTotals = emptyAging()
  const agingAccountCounts = emptyAging()
  let overdueCents = 0
  let totalOutstandingCents = 0
  let unresolvedFailedCount = 0
  let failedAccountCount = 0
  const failedInvoiceIds = new Set<string>()

  for (const row of filteredRows) {
    if (!row.balanceUnavailable) {
      totalOutstandingCents += row.totalOutstandingCents ?? 0
      overdueCents += row.overdueCents ?? 0
      for (const bucket of Object.keys(agingTotals) as AgingBucketKey[]) {
        if (row.aging[bucket] > 0) {
          agingTotals[bucket] += row.aging[bucket]
          agingAccountCounts[bucket] += 1
        }
      }
    }
    unresolvedFailedCount += row.unresolvedFailedCount
    if (row.unresolvedFailedCount > 0) {
      failedAccountCount += 1
      for (const attempt of row.failedAttempts) {
        if (!attempt.resolved) {
          failedInvoiceIds.add(attempt.invoiceId || `${row.accountId}:${attempt.transactionId}`)
        }
      }
    }
  }

  if (unverifiedAccountCount > 0) {
    incompleteData.push(`${unverifiedAccountCount} account${unverifiedAccountCount === 1 ? '' : 's'} with unverified balance`)
  }
  if (unknownDueDateCount > 0) {
    incompleteData.push(`${unknownDueDateCount} account${unknownDueDateCount === 1 ? '' : 's'} with missing due date`)
  }

  return {
    tenantId: options.tenantId,
    period,
    filters,
    summary: {
      overdueCents,
      totalOutstandingCents,
      unresolvedFailedCount,
      failedAccountCount,
      failedInvoiceCount: failedInvoiceIds.size,
      agingTotals,
      agingAccountCounts,
      unverifiedAccountCount,
      unknownDueDateCount,
    },
    rows: filteredRows,
    incompleteData,
  }
}

function centsToUsdPlain(cents: number | null): string {
  if (cents === null || !Number.isSafeInteger(cents)) return 'Unavailable'
  return (cents / 100).toFixed(2)
}

export function exportPaymentsReportCsv(result: PaymentsReportResult, mode: 'summary' | 'detail'): string {
  const filterMeta: Record<string, string> = {
    show: result.filters.show,
    aging: result.filters.bucket,
    method: result.filters.method,
    payer: result.filters.payer,
    outcome: result.filters.outcome,
    search: result.filters.search,
  }

  if (mode === 'summary') {
    const bucketLabels: [AgingBucketKey, string][] = [
      ['not-due', 'Not yet due'],
      ['1-30', '1-30 days overdue'],
      ['31-60', '31-60 days overdue'],
      ['61-90', '61-90 days overdue'],
      ['91+', '91+ days overdue'],
      ['unknown', 'Missing due date'],
    ]
    const rows = [
      ...bucketLabels.map(([key, label]) => [
        label,
        result.summary.agingAccountCounts[key],
        centsToUsdPlain(result.summary.agingTotals[key]),
      ]),
      ['Total overdue', result.rows.filter(r => (r.overdueCents ?? 0) > 0).length, centsToUsdPlain(result.summary.overdueCents)],
      ['Total outstanding', result.rows.filter(r => (r.totalOutstandingCents ?? 0) > 0).length, centsToUsdPlain(result.summary.totalOutstandingCents)],
      ['Unresolved failed payments', result.summary.unresolvedFailedCount, ''],
    ]
    return buildReportCsv(
      {
        report: 'Payments',
        mode: 'summary',
        period: result.period,
        filters: filterMeta,
        units: 'USD',
        incompleteData: result.incompleteData,
        totalMatchingRows: result.rows.length,
      },
      ['Category', 'Count', 'Amount (USD)'],
      rows,
    )
  }

  const detailRows = result.rows.map(row => [
    row.accountId,
    row.holderName,
    row.coHolders.map(h => h.name).join('; '),
    row.students.map(s => s.name).join('; '),
    centsToUsdPlain(row.totalOutstandingCents),
    centsToUsdPlain(row.overdueCents),
    row.oldestDue ?? (row.hasUnknownDueDate ? 'Unavailable' : ''),
    row.daysOverdue ?? '',
    row.lastSuccessfulPayment ? `${centsToUsdPlain(row.lastSuccessfulPayment.cents)} on ${row.lastSuccessfulPayment.date} (${row.lastSuccessfulPayment.method})` : '',
    row.latestTransaction ? `${row.latestTransaction.status} ${centsToUsdPlain(row.latestTransaction.cents)} on ${row.latestTransaction.date}` : '',
    row.status,
    row.failureReason ?? '',
    row.autopayLabel,
    row.openInvoices.map(i => i.id).join('; '),
  ])

  return buildReportCsv(
    {
      report: 'Payments',
      mode: 'detail',
      period: result.period,
      filters: filterMeta,
      units: 'USD',
      incompleteData: result.incompleteData,
      totalMatchingRows: result.rows.length,
    },
    [
      'Account ID',
      'Account holder',
      'Additional account holders',
      'Students',
      'Outstanding (USD)',
      'Overdue (USD)',
      'Oldest due',
      'Days overdue',
      'Last successful payment',
      'Latest transaction',
      'Status',
      'Failure reason',
      'Card on file',
      'Open invoice IDs',
    ],
    detailRows,
  )
}

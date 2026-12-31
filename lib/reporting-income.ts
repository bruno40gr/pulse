import {
  remaining,
  transactionStatus,
  type BillingTransaction,
  type Charge,
} from './contact-billing'
import {
  buildReportCsv,
  isIsoDay,
  resolveComparisonPeriod,
  resolveReportPeriod,
  toSchoolLocalDay,
  type ReportComparisonSpec,
  type ReportPeriodSpec,
  type ResolvedComparisonPeriod,
  type ResolvedReportPeriod,
} from './reporting-contract'
import type { CustomKpiCardConfig, ReportKpiMetricDefinition, ReportKpiPreset } from './reporting-kpi-cards'
import type { PaymentsAccountHolder, PaymentsStudent } from './reporting-payments'

export type IncomeCategory = 'tuition' | 'booking' | 'service_order' | 'retail' | 'unallocated'

export type IncomeViewMode = 'transactions' | 'service' | 'instructor' | 'method'

export type DepositStatus =
  | 'funded'
  | 'recorded_cash'
  | 'recorded_check'
  | 'unconfirmed'
  | 'reversed'
  | 'unmatched'

export type IncomeAllocationLine = {
  id: string
  category: IncomeCategory
  offeringId?: string | null
  offeringName: string
  instructorName?: string | null
  instrument?: string | null
  location?: string | null
  fundingSource?: string | null
  /** Verified line amount in USD minor units. */
  cents: number
  /** Optional overlapping tags — filterable only, never summed across rows. */
  tags?: string[]
  serviceStart?: string | null
  serviceEnd?: string | null
}

export type IncomeSourceCharge = Charge & {
  issuedAt?: string | null
  serviceStart?: string | null
  serviceEnd?: string | null
  allocations?: IncomeAllocationLine[]
}

export type IncomeSourceTransaction = BillingTransaction & {
  evidence?: string | null
  originalId?: string | null
}

export type IncomeSourceAccount = {
  tenantId: string
  accountId: string
  accountName: string
  holders: PaymentsAccountHolder[]
  students: PaymentsStudent[]
  charges: IncomeSourceCharge[]
  transactions: IncomeSourceTransaction[]
  balancesVerified?: boolean
  source?: 'native' | 'opus1'
}

export type IncomeFilters = {
  view?: IncomeViewMode
  method?: string
  category?: IncomeCategory | ''
  depositStatus?: DepositStatus | ''
  instructor?: string
  tag?: string
  search?: string
}

export type IncomeTxSortKey = 'postedDate' | 'fundedDate' | 'amount' | 'holderName'
export type IncomeGroupSortKey = 'netCollected' | 'grossReceipts' | 'change' | 'label'

export type IncomeComparisonMetric = {
  currentCents: number | null
  baselineCents: number | null
  deltaCents: number | null
  /** Null whenever baseline is zero, negative, or unknown (ODE-105). */
  deltaPercent: number | null
}

export type IncomeTransactionRow = {
  id: string
  sourceId: string
  accountId: string
  holderName: string
  holderPersonId: string | null
  coHolders: { id: string; name: string }[]
  students: { id: string; name: string }[]
  invoiceId: string | null
  invoiceReference: string | null
  invoiceDescription?: string | null
  invoiceTotalCents?: number | null
  invoiceCreditCents?: number
  invoicePaidCents?: number | null
  invoiceRemainingCents?: number | null
  invoiceStatus?: string | null
  invoiceStudentName?: string | null
  invoiceIssuedDate: string | null
  invoiceDueDate: string | null
  serviceStart: string | null
  serviceEnd: string | null
  postedDate: string
  fundedDate: string | null
  method: string
  amountCents: number
  /** Positive for receipts, negative for confirmed refunds/reversals. */
  isRefundOrReversal: boolean
  /** Processing expense absorbed by school; null when unknown. */
  processingFeeCents: number | null
  /** Verified funded amount when bank-confirmed; null when unavailable or non-bank method. */
  fundedAmountCents: number | null
  depositStatus: DepositStatus
  depositStatusLabel: string
  depositStatusTone: 'success' | 'neutral' | 'warning' | 'error' | 'info'
  cashReturnVerified?: false
  originalTransactionId: string | null
  payer: string | null
  category: IncomeCategory
  offeringName: string
  instructorName: string | null
  tags: string[]
  allocations: {
    id: string
    category: IncomeCategory
    offeringName: string
    instructorName: string | null
    amountCents: number
  }[]
}

export type IncomeBreakdownRow = {
  key: string
  label: string
  category: IncomeCategory | null
  categoryLabel: string
  grossReceiptsCents: number
  refundsAndReversalsCents: number
  netCollectedCents: number
  baselineNetCents: number | null
  deltaCents: number | null
  deltaPercent: number | null
  sharePercent: number | null
  transactionCount: number
  transactions: IncomeTransactionRow[]
}

export type IncomeReportSummary = {
  netCollected: IncomeComparisonMetric
  invoiced: IncomeComparisonMetric
  fundedToBank: {
    cents: number | null
    status: 'verified' | 'partial' | 'unavailable'
    fundedCardCount: number
    unconfirmedCardCount: number
    recordedCashCheckCents: number
  }
  grossReceiptsCents: number
  refundsAndReversalsCents: number
  processorFeesCents: number | null
  processorFeesPartiallyUnavailable: boolean
  unallocatedNetCents: number
  unmatchedReceiptsCents: number
  excludedAttemptCount: number
  excludedAttemptCents: number
  /** Dated balances shown strictly separate from period flows (ODE-105). */
  datedBalances: {
    asOf: string
    outstandingCents: number | null
    overdueCents: number | null
    unverifiedAccountCount: number
  }
}

export type IncomeReportResult = {
  tenantId: string
  period: ResolvedReportPeriod
  comparison: ResolvedComparisonPeriod | null
  filters: Required<IncomeFilters>
  summary: IncomeReportSummary
  transactions: IncomeTransactionRow[]
  breakdown: IncomeBreakdownRow[]
  availableMethods: string[]
  availableInstructors: string[]
  availableTags: string[]
  incompleteData: string[]
}

export const INCOME_KPI_CATALOG: readonly ReportKpiMetricDefinition[] = [
  { id: 'netCollected', defaultLabel: 'Net collected', format: 'currency', allowedFilterKeys: ['category', 'method', 'instructor', 'depositStatus'] },
  { id: 'invoiced', defaultLabel: 'Invoiced', format: 'currency' },
  { id: 'fundedToBank', defaultLabel: 'Funded to bank', format: 'currency', allowedFilterKeys: ['method'] },
  { id: 'grossReceipts', defaultLabel: 'Gross receipts', format: 'currency', allowedFilterKeys: ['category', 'method', 'instructor'] },
  { id: 'refundsAndReversals', defaultLabel: 'Refunds & reversals', format: 'currency', emphasis: 'error', allowedFilterKeys: ['category', 'method', 'instructor'] },
  { id: 'recordedCashCheck', defaultLabel: 'Recorded cash & check', format: 'currency' },
  { id: 'processorFees', defaultLabel: 'Processing fees', format: 'currency' },
  { id: 'unallocatedNet', defaultLabel: 'Unallocated collections', format: 'currency' },
  { id: 'paymentCount', defaultLabel: 'Payments count', format: 'count', allowedFilterKeys: ['category', 'method', 'instructor', 'depositStatus'] },
]

export const INCOME_DEFAULT_KPI_CARDS: CustomKpiCardConfig[] = [
  { id: 'income-slot-1', metricId: 'netCollected', label: 'Net collected' },
  { id: 'income-slot-2', metricId: 'invoiced', label: 'Invoiced' },
  { id: 'income-slot-3', metricId: 'paymentCount', label: 'Payments' },
]

export const INCOME_KPI_PRESETS: readonly ReportKpiPreset[] = [
  { id: 'income-slot-1', metricId: 'netCollected', label: 'Net collected', description: 'Receipts less refunds and reversals' },
  { id: 'income-slot-2', metricId: 'invoiced', label: 'Invoiced', description: 'Total billed in the selected period' },
  { id: 'income-slot-3', metricId: 'paymentCount', label: 'Payments', description: 'Completed payments collected in this period' },
  { id: 'income-preset-funded', metricId: 'fundedToBank', label: 'Funded to bank', description: 'Verified card deposits funded to bank' },
  { id: 'income-preset-cash-check', metricId: 'recordedCashCheck', label: 'Recorded cash & check', description: 'Cash and check payments recorded manually' },
  { id: 'income-preset-refunds', metricId: 'refundsAndReversals', label: 'Refunds & reversals', description: 'Total refunded or reversed in this period' },
]

/**
 * Evaluates a customizable Income KPI card over the full filtered result set before pagination.
 */
export function evaluateIncomeKpiValue(
  report: IncomeReportResult,
  card: CustomKpiCardConfig,
): number | null {
  const fk = card.filterKey ?? ''
  const fv = (card.filterValue ?? '').trim()
  const hasCardFilter = Boolean(fk && fv)

  const scopedTx = report.transactions.filter(tx => {
    if (fk === 'method' && fv && tx.method.toLowerCase() !== fv.toLowerCase()) return false
    if (fk === 'depositStatus' && fv && tx.depositStatus !== fv) return false
    return true
  })

  const scopedAllocations = (tx: IncomeTransactionRow) => tx.allocations.filter(alloc => {
    if (report.filters.category && alloc.category !== report.filters.category) return false
    if (report.filters.instructor && (alloc.instructorName ?? 'Unassigned').toLowerCase() !== report.filters.instructor.toLowerCase()) return false
    if (fk === 'category' && fv && alloc.category !== fv) return false
    if (fk === 'instructor' && fv && (alloc.instructorName ?? 'Unassigned').toLowerCase() !== fv.toLowerCase()) return false
    return true
  })

  switch (card.metricId) {
    case 'netCollected': {
      if (!hasCardFilter) return report.summary.netCollected.currentCents
      let net = 0
      for (const tx of scopedTx) {
        for (const alloc of scopedAllocations(tx)) {
          net += alloc.amountCents
        }
      }
      return net
    }
    case 'invoiced':
      return report.summary.invoiced.currentCents
    case 'fundedToBank': {
      if (!hasCardFilter) return report.summary.fundedToBank.cents
      let fundedCents = 0
      let fundedCount = 0
      let unconfirmedCount = 0
      for (const tx of scopedTx) {
        if (tx.depositStatus === 'funded' && tx.fundedAmountCents !== null) {
          fundedCents += tx.fundedAmountCents
          fundedCount += 1
        } else if (tx.depositStatus === 'unconfirmed') {
          unconfirmedCount += 1
        }
      }
      return unconfirmedCount > 0 && fundedCount === 0 ? null : fundedCents
    }
    case 'grossReceipts': {
      let gross = 0
      for (const tx of scopedTx) {
        for (const alloc of scopedAllocations(tx)) {
          if (alloc.amountCents > 0) gross += alloc.amountCents
        }
      }
      return gross
    }
    case 'refundsAndReversals': {
      let refunds = 0
      for (const tx of scopedTx) {
        for (const alloc of scopedAllocations(tx)) {
          if (alloc.amountCents < 0) refunds += Math.abs(alloc.amountCents)
        }
      }
      return refunds
    }
    case 'recordedCashCheck':
      return report.summary.fundedToBank.recordedCashCheckCents
    case 'processorFees':
      return report.summary.processorFeesCents
    case 'unallocatedNet':
      return report.summary.unallocatedNetCents
    case 'paymentCount': {
      let count = 0
      for (const tx of scopedTx) {
        if (scopedAllocations(tx).length > 0) count += 1
      }
      return count
    }
    default:
      return null
  }
}

const CATEGORY_LABELS: Record<IncomeCategory, string> = {
  tuition: 'Tuition',
  booking: 'Studio & bookings',
  service_order: 'Service orders',
  retail: 'Retail & materials',
  unallocated: 'Unallocated',
}

function resolveAccountHierarchy(account: IncomeSourceAccount): {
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

function computeComparisonMetric(current: number | null, baseline: number | null): IncomeComparisonMetric {
  if (current === null || baseline === null) {
    return { currentCents: current, baselineCents: baseline, deltaCents: null, deltaPercent: null }
  }
  const deltaCents = current - baseline
  const deltaPercent = baseline > 0 ? Math.round((deltaCents / baseline) * 1000) / 10 : null
  return { currentCents: current, baselineCents: baseline, deltaCents, deltaPercent }
}

function normalizeMethod(tx: IncomeSourceTransaction): string {
  if (tx.method && tx.method.trim()) return tx.method.trim()
  return tx.source === 'opus1' ? 'Unavailable' : 'Cash'
}

function isExcludedAttempt(tx: IncomeSourceTransaction): boolean {
  const status = transactionStatus(tx)
  const raw = (tx.sourceStatus || '').trim().toLowerCase()
  return status === 'Failed' || raw === 'failed' || raw === 'pending' || raw === 'processing' || raw === 'scheduled'
}

function isReversalOrRefund(tx: IncomeSourceTransaction): boolean {
  if (tx.cents < 0) return true
  if (tx.cashHistory?.kind === 'reversal') return true
  if (tx.evidence === 'card_reversal' || tx.evidence === 'cash_reversal') return true
  return false
}

function depositStatusMeta(status: DepositStatus): {
  label: string
  tone: 'success' | 'neutral' | 'warning' | 'error' | 'info'
} {
  switch (status) {
    case 'funded':
      return { label: 'Funded', tone: 'success' }
    case 'recorded_cash':
      return { label: 'Recorded cash', tone: 'neutral' }
    case 'recorded_check':
      return { label: 'Recorded check', tone: 'neutral' }
    case 'unconfirmed':
      return { label: 'Unconfirmed', tone: 'warning' }
    case 'reversed':
      return { label: 'Reversed', tone: 'info' }
    case 'unmatched':
      return { label: 'Unmatched', tone: 'warning' }
  }
}

function inferCategoryFromDescription(raw: string): IncomeCategory {
  const lower = raw.toLowerCase()
  if (/\b(book|merch|shirt|hoodie|retail|material|strings|sticks|reed|capo)\b/.test(lower)) return 'retail'
  if (/\b(studio|rehearsal|recording|room rental|booking)\b/.test(lower)) return 'booking'
  if (/\b(repair|setup|tuning|service order|event|workshop|camp|glee|recital)\b/.test(lower)) return 'service_order'
  return 'tuition'
}

export function formatServiceNameFromDescription(raw: string): string {
  let text = raw.trim()
  if (!text) return 'Unallocated'

  // Strip trailing month-year suffixes (e.g. "- Dec 2026")
  text = text.replace(/\s*[-–]\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+\d{4}\s*$/i, '').trim()
  // Strip trailing payment / visit / session / billing cadence suffixes
  text = text.replace(/\s*[-–]\s*(Payment|Single Visit\s*\(Credit Only\)|Single Visit|A la carte.*|Monthly.*|\d+\s+Sessions?.*)$/i, '').trim()

  // Extract instrument/program from leading "Monthly - ..." plans (e.g. "Monthly - 30 Min Private Piano")
  const monthlyLead = text.match(/^Monthly\s*[-–]\s*(.+)$/i)
  if (monthlyLead) {
    text = monthlyLead[1].trim()
  }

  // Strip leading/embedded "- Level N" and duration / Private / Group boilerplate
  text = text.replace(/\s*[-–]\s*Level\s+\d+\b/gi, ' ')
  text = text.replace(/\(\s*\d+\s*[- ]?min\s*\)/gi, ' ')
  text = text.replace(/\(\s*(Group|Private|Ages?\s+[^)]+)\s*\)/gi, ' ')
  text = text.replace(/\b\d+\s*[- ]?min\b/gi, ' ')
  text = text.replace(/\bPrivate(?=[A-Z])/g, '')
  text = text.replace(/\b(Private|Group Class|Group|Lessons?|Sessions?)\b/gi, ' ')
  text = text.replace(/\s*[-–]\s*$/g, '').replace(/^\s*[-–]\s*/g, '')
  text = text.replace(/\s{2,}/g, ' ').trim()

  // Deduplicate repeated segments like "Band - Band" or "Semi-Private - Semi-Private"
  const parts = text.split(/\s*[-–]\s*/).map(p => p.trim()).filter(Boolean)
  if (parts.length > 0) {
    const unique: string[] = []
    for (const part of parts) {
      if (!unique.some(u => u.toLowerCase() === part.toLowerCase())) {
        unique.push(part)
      }
    }
    text = unique[0] ?? text
  }

  if (/^semi$/i.test(text) || /^semi-private/i.test(raw.trim())) return 'Semi-Private'
  return text || raw.trim()
}

/**
 * Splits a receipt across verified invoice line allocations without inventing attribution.
 * When an invoice has no split line items, uses the invoice's real description for Service attribution.
 */
function allocateTransactionToLines(
  tx: BillingTransaction,
  charge: IncomeSourceCharge | null,
): {
  allocations: {
    id: string
    category: IncomeCategory
    offeringName: string
    instructorName: string | null
    amountCents: number
  }[]
  primaryCategory: IncomeCategory
  primaryOffering: string
  primaryInstructor: string | null
  tags: string[]
} {
  const lines = charge?.allocations?.filter(line => Number.isSafeInteger(line.cents) && line.cents > 0) ?? []
  if (!charge || lines.length === 0) {
    const rawDesc = (charge?.description ?? '').trim()
    if (rawDesc) {
      const category = inferCategoryFromDescription(rawDesc)
      const offeringName = formatServiceNameFromDescription(rawDesc)
      return {
        allocations: [{
          id: `${tx.id}:charge`,
          category,
          offeringName,
          instructorName: null,
          amountCents: tx.cents,
        }],
        primaryCategory: category,
        primaryOffering: offeringName,
        primaryInstructor: null,
        tags: [],
      }
    }
    return {
      allocations: [{
        id: `${tx.id}:unallocated`,
        category: 'unallocated',
        offeringName: 'Unallocated',
        instructorName: null,
        amountCents: tx.cents,
      }],
      primaryCategory: 'unallocated',
      primaryOffering: 'Unallocated',
      primaryInstructor: null,
      tags: [],
    }
  }

  const totalLineCents = lines.reduce((sum, line) => sum + line.cents, 0)
  const chargeTotal = charge.totalUnavailable ? null : Math.max(0, charge.cents - charge.credit)
  // If verified line total exceeds the known invoice total, do not invent weights.
  if (totalLineCents <= 0 || (chargeTotal !== null && totalLineCents > chargeTotal)) {
    return {
      allocations: [{
        id: `${tx.id}:unallocated`,
        category: 'unallocated',
        offeringName: 'Unallocated',
        instructorName: null,
        amountCents: tx.cents,
      }],
      primaryCategory: 'unallocated',
      primaryOffering: 'Unallocated',
      primaryInstructor: null,
      tags: [],
    }
  }

  const denominator = chargeTotal !== null && chargeTotal > totalLineCents ? chargeTotal : totalLineCents
  const sign = tx.cents < 0 ? -1 : 1
  const absTx = Math.abs(tx.cents)
  const result: {
    id: string
    category: IncomeCategory
    offeringName: string
    instructorName: string | null
    amountCents: number
  }[] = []
  const tagSet = new Set<string>()
  let allocatedAbs = 0

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]
    for (const t of line.tags ?? []) {
      const trimmed = t.trim()
      if (trimmed) tagSet.add(trimmed)
    }
    const isLastFullCover = idx === lines.length - 1 && totalLineCents === denominator
    const shareAbs = isLastFullCover
      ? Math.max(0, absTx - allocatedAbs)
      : Math.floor((absTx * line.cents) / denominator)
    allocatedAbs += shareAbs
    if (shareAbs > 0) {
      result.push({
        id: `${tx.id}:${line.id}`,
        category: line.category,
        offeringName: line.offeringName.trim() || CATEGORY_LABELS[line.category],
        instructorName: line.instructorName?.trim() || null,
        amountCents: shareAbs * sign,
      })
    }
  }

  const unallocatedAbs = absTx - allocatedAbs
  if (unallocatedAbs > 0) {
    result.push({
      id: `${tx.id}:unallocated`,
      category: 'unallocated',
      offeringName: 'Unallocated',
      instructorName: null,
      amountCents: unallocatedAbs * sign,
    })
  }

  const primary = result[0]
  return {
    allocations: result,
    primaryCategory: result.length === 1 ? primary.category : primary.category,
    primaryOffering: result.length === 1 ? primary.offeringName : `${primary.offeringName} (+${result.length - 1})`,
    primaryInstructor: primary.instructorName,
    tags: [...tagSet].sort((a, b) => a.localeCompare(b)),
  }
}

function inDateRange(day: string | null, from: string, to: string): boolean {
  return Boolean(day && day >= from && day <= to)
}

export function buildIncomeReport(
  accounts: readonly IncomeSourceAccount[],
  options: {
    tenantId: string
    period?: ReportPeriodSpec
    comparison?: ReportComparisonSpec
    filters?: IncomeFilters
    onAllocation?: (tx: IncomeTransactionRow, line: IncomeTransactionRow['allocations'][number], baseline: boolean) => void
    txSort?: { key: IncomeTxSortKey; direction: 'asc' | 'desc' }
    groupSort?: { key: IncomeGroupSortKey; direction: 'asc' | 'desc' }
    now?: Date
    today?: string
    timeZone?: string | null
  },
): IncomeReportResult {
  const period = resolveReportPeriod(options.period ?? { preset: 'last-30-days' }, {
    now: options.now,
    today: options.today,
    timeZone: options.timeZone,
  })
  const comparison = resolveComparisonPeriod(period, options.comparison ?? { mode: 'previous-period' })
  const filters: Required<IncomeFilters> = {
    view: options.filters?.view ?? 'transactions',
    method: (options.filters?.method ?? '').trim(),
    category: options.filters?.category ?? '',
    depositStatus: options.filters?.depositStatus ?? '',
    instructor: (options.filters?.instructor ?? '').trim(),
    tag: (options.filters?.tag ?? '').trim(),
    search: (options.filters?.search ?? '').trim(),
  }

  const seenTxIds = new Set<string>()
  const seenChargeIds = new Set<string>()
  const allValidTx: IncomeTransactionRow[] = []
  const availableMethodsSet = new Set<string>()
  const availableInstructorsSet = new Set<string>()
  const availableTagsSet = new Set<string>()

  let excludedAttemptCount = 0
  let excludedAttemptCents = 0
  let primaryInvoicedCents = 0
  let baselineInvoicedCents = 0
  let unknownInvoiceTotalCount = 0
  let fallbackIssueDateCount = 0
  let datedOutstandingCents = 0
  let datedOverdueCents = 0
  let unverifiedAccountCount = 0

  for (const account of accounts) {
    if (account.tenantId !== options.tenantId) continue
    const hierarchy = resolveAccountHierarchy(account)
    const chargeById = new Map<string, IncomeSourceCharge>()

    const balancesVerified = account.balancesVerified !== false
    if (!balancesVerified) unverifiedAccountCount += 1

    for (const charge of account.charges) {
      chargeById.set(charge.id, charge)
      if (seenChargeIds.has(charge.id)) continue
      seenChargeIds.add(charge.id)

      const isVoided = charge.sourceStatus === 'Voided'
      if (charge.draft || isVoided) continue

      const issueDay = toSchoolLocalDay(charge.issuedAt, period.timeZone)
      const effectiveIssueDay = issueDay ?? (isIsoDay(charge.due) ? charge.due : null)
      if (!issueDay && effectiveIssueDay) {
        if (inDateRange(effectiveIssueDay, period.from, period.to)) {
          fallbackIssueDateCount += 1
        }
      }

      if (charge.totalUnavailable) {
        if (inDateRange(effectiveIssueDay, period.from, period.to)) {
          unknownInvoiceTotalCount += 1
        }
      } else {
        const netInvoiceCents = Math.max(0, charge.cents - charge.credit)
        if (inDateRange(effectiveIssueDay, period.from, period.to)) {
          primaryInvoicedCents += netInvoiceCents
        }
        if (comparison && inDateRange(effectiveIssueDay, comparison.from, comparison.to)) {
          baselineInvoicedCents += netInvoiceCents
        }
      }

      // Dated balances kept strictly separate from period flows.
      if (balancesVerified) {
        const rem = remaining(charge)
        if (rem !== null && rem > 0) {
          datedOutstandingCents += rem
          if (isIsoDay(charge.due) && charge.due < period.today) {
            datedOverdueCents += rem
          }
        }
      }
    }

    for (const tx of account.transactions) {
      if (seenTxIds.has(tx.id)) continue
      seenTxIds.add(tx.id)

      const postedDay = toSchoolLocalDay(tx.postedDate ?? tx.date, period.timeZone)
      if (!postedDay) continue

      if (isExcludedAttempt(tx)) {
        if (inDateRange(postedDay, period.from, period.to)) {
          excludedAttemptCount += 1
          excludedAttemptCents += Math.abs(tx.cents)
        }
        continue
      }

      const method = normalizeMethod(tx)
      availableMethodsSet.add(method)

      const matchedCharge = tx.charge ? (chargeById.get(tx.charge) ?? null) : null
      const fundedDay = toSchoolLocalDay(tx.fundedDate, period.timeZone)
      const reversal = isReversalOrRefund(tx)
      const isCard = method.toLowerCase().includes('card')
      const isCheck = method.toLowerCase().includes('check')
      const isCash = method.toLowerCase().includes('cash')

      let depositStatus: DepositStatus
      if (reversal) {
        depositStatus = 'reversed'
      } else if (!matchedCharge) {
        depositStatus = 'unmatched'
      } else if (isCard) {
        depositStatus = fundedDay ? 'funded' : 'unconfirmed'
      } else if (isCheck) {
        depositStatus = 'recorded_check'
      } else if (isCash) {
        depositStatus = 'recorded_cash'
      } else {
        depositStatus = fundedDay ? 'funded' : 'unconfirmed'
      }

      const meta = depositStatusMeta(depositStatus)
      const processingFeeCents = typeof tx.surchargeCents === 'number' && Number.isSafeInteger(tx.surchargeCents) && tx.surchargeCents >= 0
        ? tx.surchargeCents
        : null
      const fundedAmountCents = depositStatus === 'funded'
        ? (processingFeeCents !== null ? tx.cents - processingFeeCents : tx.cents)
        : null

      const allocationInfo = allocateTransactionToLines(tx, matchedCharge)
      for (const alloc of allocationInfo.allocations) {
        if (alloc.instructorName) availableInstructorsSet.add(alloc.instructorName)
      }
      for (const tag of allocationInfo.tags) {
        availableTagsSet.add(tag)
      }

      const invoiceRemainingCents = matchedCharge ? remaining(matchedCharge) : null
      const invoiceStatus = matchedCharge
        ? matchedCharge.draft
          ? 'Draft'
          : invoiceRemainingCents === null
            ? (matchedCharge.sourceStatus || null)
            : invoiceRemainingCents <= 0
              ? 'Paid'
              : (matchedCharge.due && isIsoDay(matchedCharge.due) && matchedCharge.due < period.today ? 'Overdue' : 'Open')
        : null
      const matchedStudentName = matchedCharge?.student
        ? (hierarchy.students.find(s => s.id === matchedCharge.student)?.name ?? null)
        : (hierarchy.students.length === 1 ? hierarchy.students[0].name : null)

      const row: IncomeTransactionRow = {
        id: tx.id,
        sourceId: tx.id,
        accountId: account.accountId,
        holderName: hierarchy.holderName,
        holderPersonId: hierarchy.holderPersonId,
        coHolders: hierarchy.coHolders,
        students: hierarchy.students,
        invoiceId: matchedCharge?.id ?? (tx.charge || null),
        invoiceReference: matchedCharge?.reference ?? matchedCharge?.description ?? null,
        invoiceDescription: matchedCharge?.description?.trim() || null,
        invoiceTotalCents: matchedCharge && !matchedCharge.totalUnavailable && Number.isFinite(matchedCharge.cents)
          ? matchedCharge.cents
          : null,
        invoiceCreditCents: matchedCharge?.credit ?? 0,
        invoicePaidCents: matchedCharge ? matchedCharge.paid : null,
        invoiceRemainingCents,
        invoiceStatus,
        invoiceStudentName: matchedStudentName,
        invoiceIssuedDate: toSchoolLocalDay(matchedCharge?.issuedAt, period.timeZone),
        invoiceDueDate: matchedCharge && isIsoDay(matchedCharge.due) ? matchedCharge.due : null,
        serviceStart: toSchoolLocalDay(matchedCharge?.serviceStart, period.timeZone),
        serviceEnd: toSchoolLocalDay(matchedCharge?.serviceEnd, period.timeZone),
        postedDate: postedDay,
        fundedDate: fundedDay,
        method,
        amountCents: tx.cents,
        isRefundOrReversal: reversal,
        processingFeeCents,
        fundedAmountCents,
        depositStatus,
        depositStatusLabel: meta.label,
        depositStatusTone: meta.tone,
        ...(tx.cashHistory?.kind === 'reversal' ? { cashReturnVerified: false as const } : {}),
        originalTransactionId: tx.cashHistory?.kind === 'reversal'
          ? (tx.cashHistory.originalId ?? null)
          : (tx.originalId ?? null),
        payer: tx.payer?.trim() || null,
        category: allocationInfo.primaryCategory,
        offeringName: allocationInfo.primaryOffering,
        instructorName: allocationInfo.primaryInstructor,
        tags: allocationInfo.tags,
        allocations: allocationInfo.allocations,
      }
      allValidTx.push(row)
    }
  }

  // Filter function applied identically to both primary and comparison periods so deltas stay apples-to-apples.
  const matchesFilters = (tx: IncomeTransactionRow): boolean => {
    if (filters.method && tx.method.toLowerCase() !== filters.method.toLowerCase()) return false
    if (filters.depositStatus && tx.depositStatus !== filters.depositStatus) return false
    if (filters.category && !tx.allocations.some(a => a.category === filters.category)) return false
    if (filters.instructor) {
      const target = filters.instructor.toLowerCase()
      const matchesInst = tx.allocations.some(a => (a.instructorName ?? 'Unassigned').toLowerCase() === target)
      if (!matchesInst) return false
    }
    if (filters.tag) {
      const target = filters.tag.toLowerCase()
      if (!tx.tags.some(t => t.toLowerCase() === target)) return false
    }
    if (filters.search) {
      const q = filters.search.toLowerCase()
      const haystack = [
        tx.holderName,
        ...tx.coHolders.map(h => h.name),
        ...tx.students.map(s => s.name),
        tx.offeringName,
        tx.instructorName ?? '',
        tx.method,
        tx.invoiceReference ?? '',
        tx.sourceId,
      ].join(' ').toLowerCase()
      if (!haystack.includes(q)) return false
    }
    return true
  }

  const primaryTx = allValidTx.filter(tx => inDateRange(tx.postedDate, period.from, period.to) && matchesFilters(tx))
  const baselineTx = comparison
    ? allValidTx.filter(tx => inDateRange(tx.postedDate, comparison.from, comparison.to) && matchesFilters(tx))
    : []

  // Compute full-set summary metrics for primary & baseline periods.
  let grossReceiptsCents = 0
  let refundsAndReversalsCents = 0
  let fundedCardCents = 0
  let fundedCardCount = 0
  let unconfirmedCardCount = 0
  let recordedCashCheckCents = 0
  let knownFeesCents = 0
  let cardWithKnownFeeCount = 0
  let cardWithUnknownFeeCount = 0
  let unallocatedNetCents = 0
  let unmatchedReceiptsCents = 0

  const matchingAllocations = (tx: IncomeTransactionRow) => tx.allocations.filter(alloc => {
    if (filters.category && alloc.category !== filters.category) return false
    if (filters.instructor && (alloc.instructorName ?? 'Unassigned').toLowerCase() !== filters.instructor.toLowerCase()) return false
    return true
  })

  for (const tx of primaryTx) {
    const allocs = matchingAllocations(tx)
    for (const alloc of allocs) {
      if (alloc.amountCents < 0) {
        refundsAndReversalsCents += Math.abs(alloc.amountCents)
      } else {
        grossReceiptsCents += alloc.amountCents
      }
      if (alloc.category === 'unallocated') {
        unallocatedNetCents += alloc.amountCents
      }
    }
    if (tx.depositStatus === 'funded' && tx.fundedAmountCents !== null) {
      fundedCardCents += tx.fundedAmountCents
      fundedCardCount += 1
    } else if (tx.depositStatus === 'unconfirmed') {
      unconfirmedCardCount += 1
    } else if (tx.depositStatus === 'recorded_cash' || tx.depositStatus === 'recorded_check') {
      recordedCashCheckCents += tx.amountCents
    } else if (tx.depositStatus === 'unmatched') {
      unmatchedReceiptsCents += tx.amountCents
    }
    if (tx.method.toLowerCase().includes('card') && !tx.isRefundOrReversal) {
      if (tx.processingFeeCents !== null) {
        knownFeesCents += tx.processingFeeCents
        cardWithKnownFeeCount += 1
      } else {
        cardWithUnknownFeeCount += 1
      }
    }
  }

  const netCollectedCents = grossReceiptsCents - refundsAndReversalsCents
  const baselineNetCents = comparison
    ? baselineTx.reduce((sum, tx) => sum + matchingAllocations(tx).reduce((s, a) => s + a.amountCents, 0), 0)
    : null

  const fundedStatus: 'verified' | 'partial' | 'unavailable' =
    unconfirmedCardCount === 0
      ? 'verified'
      : fundedCardCount > 0
        ? 'partial'
        : 'unavailable'

  const processorFeesCents = cardWithKnownFeeCount === 0 && cardWithUnknownFeeCount > 0
    ? null
    : knownFeesCents

  // Build exclusive grouped breakdown (ODE-111): every breakdown sums to exact netCollectedCents.
  const groupMode: Exclude<IncomeViewMode, 'transactions'> =
    filters.view === 'instructor' || filters.view === 'method' ? filters.view : 'service'

  type GroupAccumulator = {
    key: string
    label: string
    category: IncomeCategory | null
    grossReceiptsCents: number
    refundsAndReversalsCents: number
    netCollectedCents: number
    baselineNetCents: number
    txIds: Set<string>
    transactions: IncomeTransactionRow[]
  }

  const groupMap = new Map<string, GroupAccumulator>()
  const ensureGroup = (key: string, label: string, category: IncomeCategory | null): GroupAccumulator => {
    const existing = groupMap.get(key)
    if (existing) return existing
    const created: GroupAccumulator = {
      key,
      label,
      category,
      grossReceiptsCents: 0,
      refundsAndReversalsCents: 0,
      netCollectedCents: 0,
      baselineNetCents: 0,
      txIds: new Set(),
      transactions: [],
    }
    groupMap.set(key, created)
    return created
  }

  const applyTxToGroups = (tx: IncomeTransactionRow, isBaseline: boolean) => {
    const allocations = matchingAllocations(tx)
    if (options.onAllocation) {
      for (const line of allocations) options.onAllocation(tx, line, isBaseline)
    }
    if (groupMode === 'method') {
      if (!allocations.length) return
      const bucket = ensureGroup(`method:${tx.method.toLowerCase()}`, tx.method, null)
      for (const { amountCents } of allocations) {
        if (isBaseline) {
          bucket.baselineNetCents += amountCents
        } else {
          if (amountCents < 0) bucket.refundsAndReversalsCents += Math.abs(amountCents)
          else bucket.grossReceiptsCents += amountCents
          bucket.netCollectedCents += amountCents
        }
      }
      if (!isBaseline && !bucket.txIds.has(tx.id)) {
        bucket.txIds.add(tx.id)
        bucket.transactions.push(tx)
      }
      return
    }

    for (const alloc of allocations) {
      const key = groupMode === 'instructor'
        ? `instructor:${(alloc.instructorName ?? 'Unassigned').toLowerCase()}`
        : `service:${alloc.category}:${alloc.offeringName.toLowerCase()}`
      const label = groupMode === 'instructor'
        ? (alloc.instructorName ?? 'Unassigned')
        : alloc.offeringName
      const cat = groupMode === 'service' ? alloc.category : null
      const bucket = ensureGroup(key, label, cat)
      if (isBaseline) {
        bucket.baselineNetCents += alloc.amountCents
      } else {
        if (alloc.amountCents < 0) bucket.refundsAndReversalsCents += Math.abs(alloc.amountCents)
        else bucket.grossReceiptsCents += alloc.amountCents
        bucket.netCollectedCents += alloc.amountCents
        if (!bucket.txIds.has(tx.id)) {
          bucket.txIds.add(tx.id)
          bucket.transactions.push(tx)
        }
      }
    }
  }

  for (const tx of primaryTx) applyTxToGroups(tx, false)
  for (const tx of baselineTx) applyTxToGroups(tx, true)

  const breakdown: IncomeBreakdownRow[] = [...groupMap.values()]
    .filter(item => item.grossReceiptsCents !== 0 || item.refundsAndReversalsCents !== 0 || (comparison && item.baselineNetCents !== 0))
    .map(item => {
      const comp = comparison
        ? computeComparisonMetric(item.netCollectedCents, item.baselineNetCents)
        : { currentCents: item.netCollectedCents, baselineCents: null, deltaCents: null, deltaPercent: null }
      const sharePercent = netCollectedCents > 0
        ? Math.round((item.netCollectedCents / netCollectedCents) * 1000) / 10
        : null
      return {
        key: item.key,
        label: item.label,
        category: item.category,
        categoryLabel: item.category ? CATEGORY_LABELS[item.category] : '',
        grossReceiptsCents: item.grossReceiptsCents,
        refundsAndReversalsCents: item.refundsAndReversalsCents,
        netCollectedCents: item.netCollectedCents,
        baselineNetCents: comp.baselineCents,
        deltaCents: comp.deltaCents,
        deltaPercent: comp.deltaPercent,
        sharePercent,
        transactionCount: item.transactions.length,
        transactions: item.transactions,
      }
    })

  // Sort transactions before pagination.
  const txSort = options.txSort ?? { key: 'postedDate', direction: 'desc' }
  primaryTx.sort((a, b) => {
    const dir = txSort.direction === 'asc' ? 1 : -1
    if (txSort.key === 'holderName') {
      const cmp = a.holderName.localeCompare(b.holderName)
      if (cmp !== 0) return cmp * dir
    } else if (txSort.key === 'amount') {
      const diff = a.amountCents - b.amountCents
      if (diff !== 0) return diff * dir
    } else if (txSort.key === 'fundedDate') {
      const aVal = a.fundedDate ?? ''
      const bVal = b.fundedDate ?? ''
      const cmp = aVal.localeCompare(bVal)
      if (cmp !== 0) return cmp * dir
    } else {
      const cmp = a.postedDate.localeCompare(b.postedDate)
      if (cmp !== 0) return cmp * dir
    }
    return b.postedDate.localeCompare(a.postedDate) || a.id.localeCompare(b.id)
  })

  // Sort grouped breakdown before pagination.
  const groupSort = options.groupSort ?? { key: 'netCollected', direction: 'desc' }
  breakdown.sort((a, b) => {
    const dir = groupSort.direction === 'asc' ? 1 : -1
    if (groupSort.key === 'label') {
      const cmp = a.label.localeCompare(b.label)
      if (cmp !== 0) return cmp * dir
    } else if (groupSort.key === 'grossReceipts') {
      const diff = a.grossReceiptsCents - b.grossReceiptsCents
      if (diff !== 0) return diff * dir
    } else if (groupSort.key === 'change') {
      const diff = (a.deltaCents ?? -Infinity) - (b.deltaCents ?? -Infinity)
      if (diff !== 0) return diff * dir
    } else {
      const diff = a.netCollectedCents - b.netCollectedCents
      if (diff !== 0) return diff * dir
    }
    return b.netCollectedCents - a.netCollectedCents || a.label.localeCompare(b.label)
  })

  const incompleteData: string[] = []
  if (unconfirmedCardCount > 0) {
    incompleteData.push(`${unconfirmedCardCount} card payment${unconfirmedCardCount === 1 ? '' : 's'} without confirmed bank funding date`)
  }
  if (cardWithUnknownFeeCount > 0) {
    incompleteData.push(`${cardWithUnknownFeeCount} card payment${cardWithUnknownFeeCount === 1 ? '' : 's'} without processor fee detail`)
  }
  if (unknownInvoiceTotalCount > 0) {
    incompleteData.push(`${unknownInvoiceTotalCount} invoice${unknownInvoiceTotalCount === 1 ? '' : 's'} with unavailable total`)
  }
  if (fallbackIssueDateCount > 0) {
    incompleteData.push(`${fallbackIssueDateCount} invoice${fallbackIssueDateCount === 1 ? '' : 's'} dated by due date (issue date unavailable)`)
  }
  if (unverifiedAccountCount > 0) {
    incompleteData.push(`${unverifiedAccountCount} account${unverifiedAccountCount === 1 ? '' : 's'} with unverified balance`)
  }

  return {
    tenantId: options.tenantId,
    period,
    comparison,
    filters,
    summary: {
      netCollected: computeComparisonMetric(netCollectedCents, baselineNetCents),
      invoiced: unknownInvoiceTotalCount > 0
        ? { currentCents: null, baselineCents: comparison ? baselineInvoicedCents : null, deltaCents: null, deltaPercent: null }
        : computeComparisonMetric(primaryInvoicedCents, comparison ? baselineInvoicedCents : null),
      fundedToBank: {
        cents: fundedStatus === 'unavailable' ? null : fundedCardCents,
        status: fundedStatus,
        fundedCardCount,
        unconfirmedCardCount,
        recordedCashCheckCents,
      },
      grossReceiptsCents,
      refundsAndReversalsCents,
      processorFeesCents,
      processorFeesPartiallyUnavailable: cardWithUnknownFeeCount > 0,
      unallocatedNetCents,
      unmatchedReceiptsCents,
      excludedAttemptCount,
      excludedAttemptCents,
      datedBalances: {
        asOf: period.today,
        outstandingCents: unverifiedAccountCount > 0 && datedOutstandingCents === 0 ? null : datedOutstandingCents,
        overdueCents: unverifiedAccountCount > 0 && datedOverdueCents === 0 ? null : datedOverdueCents,
        unverifiedAccountCount,
      },
    },
    transactions: primaryTx,
    breakdown,
    availableMethods: [...availableMethodsSet].sort((a, b) => a.localeCompare(b)),
    availableInstructors: [...availableInstructorsSet].sort((a, b) => a.localeCompare(b)),
    availableTags: [...availableTagsSet].sort((a, b) => a.localeCompare(b)),
    incompleteData,
  }
}

function centsToUsdPlain(cents: number | null): string {
  if (cents === null || !Number.isSafeInteger(cents)) return 'Unavailable'
  return (cents / 100).toFixed(2)
}

export function exportIncomeReportCsv(result: IncomeReportResult, mode: 'summary' | 'detail'): string {
  const filterMeta: Record<string, string> = {
    view: result.filters.view,
    method: result.filters.method,
    category: result.filters.category,
    depositStatus: result.filters.depositStatus,
    instructor: result.filters.instructor,
    tag: result.filters.tag,
    search: result.filters.search,
    comparison: result.comparison ? `${result.comparison.from} to ${result.comparison.to}` : 'none',
  }

  if (mode === 'summary') {
    const rows: (string | number | null)[][] = [
      ['Net collected', centsToUsdPlain(result.summary.netCollected.currentCents), centsToUsdPlain(result.summary.netCollected.baselineCents), centsToUsdPlain(result.summary.netCollected.deltaCents), result.summary.netCollected.deltaPercent !== null ? `${result.summary.netCollected.deltaPercent}%` : 'Unavailable'],
      ['Gross receipts', centsToUsdPlain(result.summary.grossReceiptsCents), '', '', ''],
      ['Refunds & reversals', centsToUsdPlain(result.summary.refundsAndReversalsCents), '', '', ''],
      ['Invoiced', centsToUsdPlain(result.summary.invoiced.currentCents), centsToUsdPlain(result.summary.invoiced.baselineCents), centsToUsdPlain(result.summary.invoiced.deltaCents), result.summary.invoiced.deltaPercent !== null ? `${result.summary.invoiced.deltaPercent}%` : 'Unavailable'],
      ['Funded to bank', centsToUsdPlain(result.summary.fundedToBank.cents), '', '', result.summary.fundedToBank.status],
      ['Recorded cash & check', centsToUsdPlain(result.summary.fundedToBank.recordedCashCheckCents), '', '', ''],
      ['Processor fees (school expense)', centsToUsdPlain(result.summary.processorFeesCents), '', '', result.summary.processorFeesPartiallyUnavailable ? 'Partial' : 'Verified'],
      ['Unallocated net collections', centsToUsdPlain(result.summary.unallocatedNetCents), '', '', ''],
      ['Unmatched receipts', centsToUsdPlain(result.summary.unmatchedReceiptsCents), '', '', ''],
      ['Excluded failed/pending attempts', centsToUsdPlain(result.summary.excludedAttemptCents), '', '', `${result.summary.excludedAttemptCount} attempts`],
      ['Dated outstanding balance (as of ' + result.summary.datedBalances.asOf + ')', centsToUsdPlain(result.summary.datedBalances.outstandingCents), '', '', ''],
      ['Dated overdue balance (as of ' + result.summary.datedBalances.asOf + ')', centsToUsdPlain(result.summary.datedBalances.overdueCents), '', '', ''],
      ...result.breakdown.map(row => [
        `Breakdown: ${row.label}`,
        centsToUsdPlain(row.netCollectedCents),
        centsToUsdPlain(row.baselineNetCents),
        centsToUsdPlain(row.deltaCents),
        row.deltaPercent !== null ? `${row.deltaPercent}%` : 'Unavailable',
      ]),
    ]
    return buildReportCsv(
      {
        report: 'Income',
        mode: 'summary',
        period: result.period,
        filters: filterMeta,
        units: 'USD',
        incompleteData: result.incompleteData,
        totalMatchingRows: result.transactions.length,
      },
      ['Metric', 'Current (USD)', 'Comparison (USD)', 'Change (USD)', 'Change / Note'],
      rows,
    )
  }

  const rows: (string | number | null)[][] = result.transactions.map(tx => [
    tx.sourceId,
    tx.accountId,
    tx.holderName,
    tx.invoiceId ?? 'Unmatched',
    tx.invoiceReference ?? '',
    tx.invoiceIssuedDate ?? 'Unavailable',
    tx.invoiceDueDate ?? 'Unavailable',
    tx.postedDate,
    tx.fundedDate ?? (tx.depositStatus === 'recorded_cash' || tx.depositStatus === 'recorded_check' ? 'Recorded manually' : 'Unavailable'),
    tx.method,
    centsToUsdPlain(tx.amountCents),
    centsToUsdPlain(tx.processingFeeCents),
    centsToUsdPlain(tx.fundedAmountCents),
    tx.depositStatusLabel,
    tx.offeringName,
    tx.instructorName ?? '',
    tx.originalTransactionId ?? '',
  ])

  return buildReportCsv(
    {
      report: 'Income',
      mode: 'detail',
      period: result.period,
      filters: filterMeta,
      units: 'USD',
      incompleteData: result.incompleteData,
      totalMatchingRows: result.transactions.length,
    },
    [
      'Source Transaction ID',
      'Account ID',
      'Account Holder',
      'Invoice ID',
      'Invoice Reference',
      'Invoice Issued Date',
      'Invoice Due Date',
      'Posted Date',
      'Funded Date',
      'Method',
      'Amount (USD)',
      'Processing Fee (USD)',
      'Funded Amount (USD)',
      'Deposit Status',
      'Offering',
      'Instructor',
      'Original Transaction ID',
    ],
    rows,
  )
}

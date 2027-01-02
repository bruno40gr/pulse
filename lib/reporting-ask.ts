import { enrollmentImpact, enrollmentReceipts, type EnrollmentLink } from './reporting-enrollment-impact'
import { reportContext, reportTarget } from './reporting-ask-context'
import {
  resolveReportPeriod,
  parseReportPeriodParams,
  parseReportComparisonParams,
  validTimeZone,
  type ReportPeriodSpec,
  type ResolvedReportPeriod,
} from './reporting-contract'
import { buildIncomeReport, type IncomeReportResult, type IncomeSourceAccount } from './reporting-income'
import { buildMakeupsReport, type MakeupSourceOccurrence } from './reporting-makeups'
import { buildPaymentsReport, type PaymentsSourceAccount } from './reporting-payments'
import {
  buildPayrollReport,
  type PayrollSourceOccurrence,
  type TeacherPayTerm,
} from './reporting-payroll'
import { buildTuitionReport, type TuitionSourceSubscription } from './reporting-tuition'

export type ReportingAskTarget = 'payments' | 'income' | 'tuition' | 'makeups' | 'payroll'

export type InterpretedReportingQuestion =
  | {
      kind: 'resolved'
      reportId: ReportingAskTarget
      reportLabel: string
      reportHref: string
      period: ReportPeriodSpec
      filters: Record<string, string>
      intentSummary: string
    }
  | {
      kind: 'clarify'
      prompt: string
      suggestions: string[]
    }

export type ReportingAskAnswer = {
  openEnrollment?: boolean
  openCalendar?: boolean
  openings?: {
    teacher?: string; student?: string; instrument: string; duration: number; date: string; notice: string
    slots: { start: string; end: string; room: string }[]
  }
  financial?: { primary: number; caption: string }
  analysis?: unknown[]
  blocks?: {
    prose?: {text: string; bold: boolean}[]
    subject: string; phrase: string; summary: string; caption: string; title: string; label: string
    items: { label: string; value: string }[]; notes: string[]
  }[]
  schedule?: import('./agent/billing').BillingContext | import('./agent/desk').DeskState | import('./agent/availability').SlotContext | { kind: 'roster'; day: string }
  status: 'answered' | 'clarify' | 'unavailable'
  question: string
  reportId?: ReportingAskTarget
  reportLabel?: string
  reportHref?: string
  interpretedPeriod?: ResolvedReportPeriod
  interpretedFilters?: Record<string, string>
  answer: string
  metrics?: { label: string; value: string }[]
  incompleteData?: string[]
  suggestions?: string[]
}

export type ScheduledSummaryCadence = 'weekly' | 'monthly'

export type ScheduledReportSummary = {
  id: string
  name: string
  reportId: ReportingAskTarget
  period: ReportPeriodSpec
  filters: Record<string, string>
  cadence: ScheduledSummaryCadence
  timeZone: string
  status: 'active' | 'paused'
  /** Delivery channels remain explicitly undecided until configured (ODE-113). */
  deliveryChannel: 'undecided'
  updatedAt: string
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const reportDate = (day: string) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
})
const fmtMoney = (cents: number | null) => (cents === null || !Number.isFinite(cents) ? 'Unavailable' : usd.format(cents / 100))

function detectPeriodFromQuestion(lower: string): ReportPeriodSpec {
  if (/\blast month\b/.test(lower)) return { preset: 'last-month' }
  if (/\bthis month\b/.test(lower)) return { preset: 'this-month' }
  if (/\bthis quarter\b/.test(lower)) return { preset: 'this-quarter' }
  if (/\byear to date\b|\bytd\b|\bthis year\b/.test(lower)) return { preset: 'year-to-date' }
  if (/\blast 12 months\b|\bpast year\b/.test(lower)) return { preset: 'last-12-months' }
  if (/\blast 6 months\b/.test(lower)) return { preset: 'last-6-months' }
  if (/\blast 3 months\b|\blast 90 days\b/.test(lower)) return { preset: 'last-3-months' }
  return { preset: 'last-30-days' }
}

/**
 * Deterministically maps plain-language school questions onto verified Odeon reports
 * with explicit period and filter interpretation. Never fabricates answers or triggers actions.
 */
function identifyReport(question: string): InterpretedReportingQuestion {
  const trimmed = question.trim()
  if (trimmed.length < 3) {
    return {
      kind: 'clarify',
      prompt: 'Ask a specific reporting question about payments, income, tuition, makeups, or teaching hours.',
      suggestions: [
        'How much is overdue right now?',
        'Which accounts have failed payments?',
        'How much did we collect last month?',
        'What changed in recurring tuition this month?',
        'How many makeups are still owed?',
      ],
    }
  }

  const lower = trimmed.toLowerCase()
  const period = detectPeriodFromQuestion(lower)

  if (/\b(failed payments?|card decline|declined|overdue|unpaid|owes|past due|balance)\b/.test(lower)) {
    const failed = /\b(failed|decline|declined)\b/.test(lower)
    const overdue = /\b(overdue|past due|oldest)\b/.test(lower)
    const show = failed ? 'failed' : overdue ? 'overdue' : 'open'
    return {
      kind: 'resolved',
      reportId: 'payments',
      reportLabel: 'Payments',
      reportHref: '/dashboard/reporting/payments',
      period,
      filters: { show },
      intentSummary: failed ? 'Unresolved failed payments' : overdue ? 'Overdue account balances' : 'Open unpaid balances',
    }
  }

  if (/\b(collect|collected|collections|income|revenue|deposit|deposits|funded|refund|reconciliation)\b/.test(lower)) {
    return {
      kind: 'resolved',
      reportId: 'income',
      reportLabel: 'Income',
      reportHref: '/dashboard/reporting/income',
      period,
      filters: { view: 'transactions' },
      intentSummary: 'Net collections and bank deposits',
    }
  }

  if (/\b(makeup|makeups|missed lesson|attendance|no-show|excused)\b/.test(lower)) {
    const owed = /\b(owed|unbooked|available)\b/.test(lower)
    return {
      kind: 'resolved',
      reportId: 'makeups',
      reportLabel: 'Makeups',
      reportHref: '/dashboard/reporting/makeups',
      period,
      filters: owed ? { makeupStatus: 'owed' } : {},
      intentSummary: owed ? 'Unbooked makeup lessons still owed' : 'Attendance and makeup credits',
    }
  }

  if (/\b(tuition|mrr|recurring|retention|churn|cancel|cancellations|pause|paused|subscription)\b/.test(lower)) {
    const effectivePeriod: ReportPeriodSpec = /\blast 30 days\b/.test(lower) ? period : (period.preset === 'last-30-days' ? { preset: 'this-month' } : period)
    return {
      kind: 'resolved',
      reportId: 'tuition',
      reportLabel: 'Tuition',
      reportHref: '/dashboard/reporting/tuition',
      period: effectivePeriod,
      filters: {},
      intentSummary: 'Recurring tuition and student retention',
    }
  }

  if (/\b(payroll|teaching hours|teacher hours|cover|substitute|teacher pay)\b/.test(lower)) {
    return {
      kind: 'resolved',
      reportId: 'payroll',
      reportLabel: 'Payroll',
      reportHref: '/dashboard/reporting/payroll',
      period,
      filters: {},
      intentSummary: 'Verified teaching hours and payroll review',
    }
  }

  return {
    kind: 'clarify',
    prompt: 'Clarify which school report you want to check so the numbers trace to one verified calculation.',
    suggestions: [
      'How much is overdue right now?',
      'How much did we collect last month?',
      'What changed in recurring tuition this month?',
      'How many makeups are still owed?',
      'Check teaching hours for this month',
    ],
  }
}

// Never report zero matches for an invalid filter supplied by a client.
const filterOptions: Record<string, readonly string[]> = {
  view: ['transactions', 'service', 'instructor', 'method'],
  category: ['tuition', 'booking', 'service_order', 'retail', 'unallocated'],
  depositStatus: ['funded', 'recorded_cash', 'recorded_check', 'unconfirmed', 'reversed', 'unmatched'],
  show: ['open', 'overdue', 'failed', 'resolved', 'all'],
  bucket: ['not-due', '1-30', '31-60', '61-90', '91+', 'unknown'],
  attendance: ['attended', 'missed', 'canceled', 'unmarked'],
  makeupStatus: ['owed', 'booked', 'used', 'expired', 'forfeited', 'none', 'unknown'],
  movement: ['active', 'started', 'paused', 'returned', 'ended', 'price-changed', 'scheduled-future', 'incomplete'],
  onlyExceptions: ['true', 'false'],
  onlyCovers: ['true', 'false'],
}

const reportTerms: Record<ReportingAskTarget, string> = {
  payments: 'balance', income: 'income', tuition: 'tuition', makeups: 'makeups', payroll: 'payroll',
}

const enrollmentWords = /\b(?:enrollments?|enrolments?|new students?|students? leaving|rate adjustments?|tuition changes?|withdrawals?|withdrew|pauses?|paused|returns?|rate changes?|price changes?|tuition adjustments?)\b/i

export function asksForEnrollmentImpact(question: string) {
  return enrollmentWords.test(question) || /\b(?:why|what drove|what caused)\b/i.test(question)
}

export function interpretReportingQuestion(question: string, params?: URLSearchParams): InterpretedReportingQuestion {
  const id = reportTarget(params?.get('report') ?? null)
  const base = identifyReport(question)
  const enrollment = enrollmentWords.test(question)
  const explicit = enrollment && (base.kind === 'clarify' || (id === 'income' && base.reportId === 'tuition'))
    ? identifyReport((id === 'tuition' ? 'tuition ' : 'income ') + question)
    : base
  if (!id || !params || (explicit.kind === 'resolved' && explicit.reportId !== id)) return explicit

  const lower = question.trim().toLowerCase().replace(/[?.!]+$/, '').trim()
  const followUp = /^(?:(?:and|what about|how about|show me|for) )?(?:last month|this month|this quarter|last (?:3|6|12) months|last 30 days|year to date|ytd|this year|past year|last 90 days)$/.test(lower)
  const breakdown = lower.match(/^(?:(?:and |what about )?by |break (?:it|that) down by )(teacher|instructor|service|payment method)s?$/)
  const incomeFollowUp = id === 'income' &&
    /^(?:why|why (?:did (?:it|that) (?:drop|fall|rise|change|increase|decrease)|is (?:it|that) (?:up|down))|what (?:changed|drove (?:that|the change))|break (?:it|that) down)(?: (?:this|last) month)?$/.test(lower)
  if (explicit.kind === 'clarify' && !followUp && !incomeFollowUp && !(id === 'income' && breakdown)) return explicit
  const target = explicit.kind === 'resolved' ? explicit : identifyReport(reportTerms[id])
  if (target.kind === 'clarify') return target

  const context = reportContext(id, params)
  const period = parseReportPeriodParams(context)
  if ('error' in period) return { kind: 'clarify', prompt: period.error, suggestions: [] }
  for (const key of ['period', 'from', 'to', 'report']) context.delete(key)
  const filters = { ...target.filters, ...Object.fromEntries(context) }
  if (explicit.kind === 'resolved' && id === 'payments') filters.show = explicit.filters.show
  if (target.filters.makeupStatus) filters.makeupStatus = target.filters.makeupStatus
  for (const [key, value] of Object.entries(filters)) {
    if (filterOptions[key] && !filterOptions[key].includes(value)) {
      return { kind: 'clarify', prompt: 'Check the selected report filters and try again.', suggestions: [] }
    }
  }
  if (id === 'income' && breakdown) {
    const by = breakdown[1]
    filters.view = by === 'payment method' ? 'method' : by === 'service' ? 'service' : 'instructor'
  }
  const requested = detectPeriodFromQuestion(lower)
  return {
    ...target,
    period: requested.preset !== 'last-30-days' || /\blast 30 days\b/.test(lower) ? requested : period,
    filters,
  }
}

export type ReportingAskSources = {
  paymentsAccounts?: readonly PaymentsSourceAccount[]
  incomeAccounts?: readonly IncomeSourceAccount[]
  enrollmentLinks?: readonly EnrollmentLink[]
  tuitionSubscriptions?: readonly TuitionSourceSubscription[]
  makeupOccurrences?: readonly MakeupSourceOccurrence[]
  payrollOccurrences?: readonly PayrollSourceOccurrence[]
  payrollTerms?: readonly TeacherPayTerm[]
  includePayrollCompensation?: boolean
}

function collectionChanges(report: IncomeReportResult): Pick<ReportingAskAnswer, 'answer' | 'metrics'> {
  const { baselineCents, currentCents, deltaCents } = report.summary.netCollected
  const comparison = report.comparison
  if (!comparison || baselineCents == null || currentCents == null || deltaCents == null) {
    return { answer: 'Choose a comparison period to see what changed.' }
  }
  const dates = `${comparison.from} to ${comparison.to}`
  const movement = deltaCents === 0
    ? `held steady at ${fmtMoney(currentCents)}`
    : `${deltaCents < 0 ? 'fell' : 'rose'} by ${fmtMoney(Math.abs(deltaCents))}, from ${fmtMoney(baselineCents)} to ${fmtMoney(currentCents)}`
  const answer = `Net collections ${movement} compared with ${dates}.`
  const rows = report.breakdown
  if (rows.some(row => row.deltaCents == null) ||
      rows.reduce((sum, row) => sum + row.netCollectedCents, 0) !== currentCents ||
      rows.reduce((sum, row) => sum + (row.baselineNetCents ?? 0), 0) !== baselineCents) {
    return { answer: answer + ' The breakdown could not be verified.' }
  }

  const changes = rows.map(row => ({
    label: row.categoryLabel ? `${row.label} · ${row.categoryLabel}` : row.label,
    cents: row.deltaCents ?? 0,
  })).filter(row => row.cents !== 0).sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))
  const shown = changes.slice(0, 3)
  if (changes.length > shown.length) {
    const cents = changes.slice(shown.length).reduce((sum, row) => sum + row.cents, 0)
    shown.push({ label: 'Other changes combined', cents })
  }
  return {
    answer,
    metrics: shown.map(({ label, cents }) => ({ label, value: (cents > 0 ? '+' : '') + fmtMoney(cents) })),
  }
}

/**
 * Answers a plain-language question using the exact same report calculators as saved reports.
 */
export function answerReportingQuestion(
  question: string,
  sources: ReportingAskSources,
  options: {
    tenantId: string
    interpreted?: InterpretedReportingQuestion
    now?: Date
    today?: string
    timeZone?: string | null
  },
): ReportingAskAnswer {
  const interpreted = options.interpreted ?? interpretReportingQuestion(question)
  if (interpreted.kind === 'clarify') {
    return {
      status: 'clarify',
      question,
      answer: interpreted.prompt,
      suggestions: interpreted.suggestions,
    }
  }

  const period = resolveReportPeriod(interpreted.period, {
    now: options.now,
    today: options.today,
    timeZone: options.timeZone,
  })

  if (interpreted.reportId === 'payments') {
    if (!sources.paymentsAccounts) {
      return {
        status: 'unavailable',
        question,
        reportId: 'payments',
        reportLabel: 'Payments',
        reportHref: interpreted.reportHref,
        interpretedPeriod: period,
        interpretedFilters: interpreted.filters,
        answer: 'Payments data is unavailable for this school right now.',
      }
    }
    const report = buildPaymentsReport(sources.paymentsAccounts, {
      tenantId: options.tenantId,
      period: interpreted.period,
      today: period.today,
      timeZone: period.timeZone,
      filters: interpreted.filters,
    })
    return {
      status: 'answered',
      question,
      reportId: 'payments',
      reportLabel: 'Payments',
      reportHref: interpreted.reportHref,
      interpretedPeriod: report.period,
      interpretedFilters: interpreted.filters,
      financial: {
        primary: interpreted.filters.show === 'failed' ? 2 : interpreted.filters.show === 'overdue' ? 0 : 1,
        caption: `${report.rows.length} matching account${report.rows.length === 1 ? '' : 's'} · As of ${reportDate(report.period.today)}`,
      },
      answer: `As of ${report.period.today}, ${fmtMoney(report.summary.overdueCents)} is overdue across ${report.rows.length} matching account${report.rows.length === 1 ? '' : 's'}, with ${fmtMoney(report.summary.totalOutstandingCents)} total outstanding and ${report.summary.failedAccountCount} account${report.summary.failedAccountCount === 1 ? '' : 's'} with failed payments.`,
      metrics: [
        { label: 'Overdue', value: fmtMoney(report.summary.overdueCents) },
        { label: 'Total outstanding', value: fmtMoney(report.summary.totalOutstandingCents) },
        { label: 'Accounts with failed payments', value: String(report.summary.failedAccountCount) },
      ],
      incompleteData: report.incompleteData,
    }
  }

  if (interpreted.reportId === 'income') {
    if (!sources.incomeAccounts) {
      return {
        status: 'unavailable',
        question,
        reportId: 'income',
        reportLabel: 'Income',
        reportHref: interpreted.reportHref,
        interpretedPeriod: period,
        interpretedFilters: interpreted.filters,
        answer: 'Income data is unavailable for this school right now.',
      }
    }
    const withEnrollment = asksForEnrollmentImpact(question)
    const compare = withEnrollment || /\b(?:why|compare|comparison|year over year|break (?:it|that) down|by (?:teacher|instructor|service|payment method)s?|change[ds]?|drove|drop(?:ped)?|fall|fell|rise|rose|up|down|grew|growth|increas(?:e|ed)|decreas(?:e|ed)|declin(?:e|ed)|versus|vs)\b/i.test(question)
    const params = new URLSearchParams(interpreted.filters)
    if (/\b(?:same (?:period|month) last year|prior year|year over year)\b/i.test(question)) {
      params.set('compare', 'prior-year')
      params.delete('compareFrom')
      params.delete('compareTo')
    }
    const comparison = parseReportComparisonParams(params)
    if ('error' in comparison || (compare && comparison.mode === 'none')) {
      return {
        status: 'clarify', question,
        answer: 'error' in comparison ? comparison.error : 'Choose a comparison period in Income to see what changed.',
      }
    }
    const receipts = enrollmentReceipts(options.tenantId, sources.enrollmentLinks)
    const report = buildIncomeReport(sources.incomeAccounts, {
      onAllocation: withEnrollment ? receipts.record : undefined,
      comparison,
      tenantId: options.tenantId,
      period: interpreted.period,
      today: period.today,
      timeZone: period.timeZone,
      filters: interpreted.filters,
    })
    if (compare) {
      const change = collectionChanges(report)
      const impact = withEnrollment ? enrollmentImpact(report, sources.tuitionSubscriptions, receipts.cents) : null
      return {
        status: 'answered', question,
        reportId: 'income',
        reportLabel: 'Income',
        reportHref: interpreted.reportHref,
        interpretedPeriod: report.period,
        interpretedFilters: Object.fromEntries(params),
        answer: impact ? change.answer + ' ' + impact.note : change.answer,
        metrics: impact?.metrics?.length && enrollmentWords.test(question) ? impact.metrics : change.metrics,
        incompleteData: [...report.incompleteData, ...(impact?.incompleteData ?? [])],
      }
    }
    return {
      status: 'answered',
      question,
      reportId: 'income',
      reportLabel: 'Income',
      reportHref: interpreted.reportHref,
      interpretedPeriod: report.period,
      interpretedFilters: interpreted.filters,
      financial: { primary: 0, caption: reportDate(report.period.from) + ' – ' + reportDate(report.period.to) },
      answer: `Net collections totaled ${fmtMoney(report.summary.netCollected.currentCents)} from ${reportDate(report.period.from)} to ${reportDate(report.period.to)}. Invoices totaled ${fmtMoney(report.summary.invoiced.currentCents)}.`,
      metrics: [
        { label: 'Net collected', value: fmtMoney(report.summary.netCollected.currentCents) },
        { label: 'Invoiced', value: fmtMoney(report.summary.invoiced.currentCents) },
        { label: 'Funded to bank', value: fmtMoney(report.summary.fundedToBank.cents) },
      ],
      incompleteData: report.incompleteData,
    }
  }

  if (interpreted.reportId === 'tuition') {
    if (!sources.tuitionSubscriptions) {
      return {
        status: 'unavailable',
        question,
        reportId: 'tuition',
        reportLabel: 'Tuition',
        reportHref: interpreted.reportHref,
        interpretedPeriod: period,
        interpretedFilters: interpreted.filters,
        answer: 'Recurring tuition data is unavailable for this school right now.',
      }
    }
    const report = buildTuitionReport(sources.tuitionSubscriptions, {
      tenantId: options.tenantId,
      period: interpreted.period,
      today: period.today,
      timeZone: period.timeZone,
      filters: interpreted.filters,
    })
    const rec = report.summary.reconciliation
    const cohort = report.summary.cohort
    return {
      status: 'answered',
      question,
      reportId: 'tuition',
      reportLabel: 'Tuition',
      reportHref: interpreted.reportHref,
      interpretedPeriod: report.period,
      interpretedFilters: interpreted.filters,
      financial: {
        primary: 0,
        caption: `${rec.closingSubscriptions} subscription${rec.closingSubscriptions === 1 ? '' : 's'} · As of ${reportDate(report.period.to)}`,
      },
      answer: `Closing monthly recurring tuition is ${fmtMoney(rec.closingMonthlyCents)} (net change ${fmtMoney(rec.netMonthlyChangeCents)}) across ${cohort.closingUniqueStudents} active unique student${cohort.closingUniqueStudents === 1 ? '' : 's'} (${rec.closingSubscriptions} subscriptions).`,
      metrics: [
        { label: 'Monthly recurring tuition', value: fmtMoney(rec.closingMonthlyCents) },
        { label: 'Net tuition change', value: fmtMoney(rec.netMonthlyChangeCents) },
        { label: 'Active students', value: String(cohort.closingUniqueStudents) },
      ],
      incompleteData: report.incompleteData,
    }
  }

  if (interpreted.reportId === 'makeups') {
    if (!sources.makeupOccurrences) {
      return {
        status: 'unavailable',
        question,
        reportId: 'makeups',
        reportLabel: 'Makeups',
        reportHref: interpreted.reportHref,
        interpretedPeriod: period,
        interpretedFilters: interpreted.filters,
        answer: 'Attendance and makeup data is unavailable for this school right now.',
      }
    }
    const report = buildMakeupsReport(sources.makeupOccurrences, {
      tenantId: options.tenantId,
      period: interpreted.period,
      today: period.today,
      timeZone: period.timeZone,
      filters: interpreted.filters,
    })
    return {
      status: 'answered',
      question,
      reportId: 'makeups',
      reportLabel: 'Makeups',
      reportHref: interpreted.reportHref,
      interpretedPeriod: report.period,
      interpretedFilters: interpreted.filters,
      answer: `${report.summary.owedCount} makeup lesson${report.summary.owedCount === 1 ? ' is' : 's are'} still owed (unbooked), ${report.summary.bookedCount} booked, and ${report.summary.missedCount} missed lesson${report.summary.missedCount === 1 ? '' : 's'} recorded in this period.`,
      metrics: [
        { label: 'Makeups owed', value: String(report.summary.owedCount) },
        { label: 'Booked makeups', value: String(report.summary.bookedCount) },
        { label: 'Missed lessons', value: String(report.summary.missedCount) },
      ],
      incompleteData: report.incompleteData,
    }
  }

  if (!sources.payrollOccurrences) {
    return {
      status: 'unavailable',
      question,
      reportId: 'payroll',
      reportLabel: 'Payroll',
      reportHref: interpreted.reportHref,
      interpretedPeriod: period,
      interpretedFilters: interpreted.filters,
      answer: 'Payroll teaching hours are unavailable for this school right now.',
    }
  }

  const report = buildPayrollReport(sources.payrollOccurrences, sources.payrollTerms ?? [], {
    tenantId: options.tenantId,
    includeCompensation: Boolean(sources.includePayrollCompensation),
    period: interpreted.period,
    today: period.today,
    timeZone: period.timeZone,
    filters: {
      teacher: interpreted.filters.teacher,
      search: interpreted.filters.search,
      onlyCovers: interpreted.filters.onlyCovers === 'true',
      onlyExceptions: interpreted.filters.onlyExceptions === 'true',
    },
  })
  return {
    status: 'answered',
    question,
    reportId: 'payroll',
    reportLabel: 'Payroll',
    reportHref: interpreted.reportHref,
    interpretedPeriod: report.period,
    interpretedFilters: interpreted.filters,
    answer: `${report.summary.totalHours} total hours (${report.summary.confirmedHours}h teaching across ${report.summary.confirmedLessonCount} lesson${report.summary.confirmedLessonCount === 1 ? '' : 's'} and ${report.summary.adminHours}h admin).`,
    metrics: [
      { label: 'Total hours', value: `${report.summary.totalHours}h` },
      { label: 'Teaching hours', value: `${report.summary.confirmedHours}h` },
      { label: 'Admin hours', value: `${report.summary.adminHours}h` },
    ],
    incompleteData: [],
  }
}

export function setScheduledSummaryState(
  summary: ScheduledReportSummary,
  status: 'active' | 'paused',
  now: Date = new Date(),
): ScheduledReportSummary {
  return {
    ...summary,
    status,
    timeZone: validTimeZone(summary.timeZone),
    deliveryChannel: 'undecided',
    updatedAt: now.toISOString(),
  }
}

import {
  resolveReportPeriod,
  validTimeZone,
  type ReportPeriodSpec,
  type ResolvedReportPeriod,
} from './reporting-contract'
import { buildIncomeReport, type IncomeSourceAccount } from './reporting-income'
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
export function interpretReportingQuestion(question: string): InterpretedReportingQuestion {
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

  if (/\b(failed payment|card decline|declined|overdue|unpaid|owes|past due|balance)\b/.test(lower)) {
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

  if (/\b(collect|collected|income|revenue|deposit|deposits|funded|refund|reconciliation)\b/.test(lower)) {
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

export type ReportingAskSources = {
  paymentsAccounts?: readonly PaymentsSourceAccount[]
  incomeAccounts?: readonly IncomeSourceAccount[]
  tuitionSubscriptions?: readonly TuitionSourceSubscription[]
  makeupOccurrences?: readonly MakeupSourceOccurrence[]
  payrollOccurrences?: readonly PayrollSourceOccurrence[]
  payrollTerms?: readonly TeacherPayTerm[]
  includePayrollCompensation?: boolean
}

/**
 * Answers a plain-language question using the exact same report calculators as saved reports.
 */
export function answerReportingQuestion(
  question: string,
  sources: ReportingAskSources,
  options: {
    tenantId: string
    now?: Date
    today?: string
    timeZone?: string | null
  },
): ReportingAskAnswer {
  const interpreted = interpretReportingQuestion(question)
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
      filters: { show: (interpreted.filters.show as 'open' | 'overdue' | 'failed') || 'open' },
    })
    return {
      status: 'answered',
      question,
      reportId: 'payments',
      reportLabel: 'Payments',
      reportHref: interpreted.reportHref,
      interpretedPeriod: report.period,
      interpretedFilters: interpreted.filters,
      answer: `${fmtMoney(report.summary.overdueCents)} is overdue across ${report.rows.length} matching account${report.rows.length === 1 ? '' : 's'}, with ${fmtMoney(report.summary.totalOutstandingCents)} total outstanding and ${report.summary.unresolvedFailedCount} unresolved failed payment${report.summary.unresolvedFailedCount === 1 ? '' : 's'}.`,
      metrics: [
        { label: 'Overdue', value: fmtMoney(report.summary.overdueCents) },
        { label: 'Total outstanding', value: fmtMoney(report.summary.totalOutstandingCents) },
        { label: 'Failed payments', value: String(report.summary.unresolvedFailedCount) },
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
    const report = buildIncomeReport(sources.incomeAccounts, {
      tenantId: options.tenantId,
      period: interpreted.period,
      today: period.today,
      timeZone: period.timeZone,
    })
    return {
      status: 'answered',
      question,
      reportId: 'income',
      reportLabel: 'Income',
      reportHref: interpreted.reportHref,
      interpretedPeriod: report.period,
      interpretedFilters: interpreted.filters,
      answer: `Net collected for ${report.period.label} (${report.period.from} to ${report.period.to}) is ${fmtMoney(report.summary.netCollected.currentCents)}, with ${fmtMoney(report.summary.invoiced.currentCents)} invoiced and ${fmtMoney(report.summary.fundedToBank.cents)} funded to bank.`,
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
      filters: interpreted.filters.makeupStatus === 'owed' ? { makeupStatus: 'owed' } : {},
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
  })
  return {
    status: 'answered',
    question,
    reportId: 'payroll',
    reportLabel: 'Payroll',
    reportHref: interpreted.reportHref,
    interpretedPeriod: report.period,
    interpretedFilters: interpreted.filters,
    answer: `${report.summary.confirmedHours} confirmed teaching hours across ${report.summary.confirmedLessonCount} lesson${report.summary.confirmedLessonCount === 1 ? '' : 's'}, with ${report.summary.exceptionCount} item${report.summary.exceptionCount === 1 ? '' : 's'} needing review.`,
    metrics: [
      { label: 'Confirmed hours', value: String(report.summary.confirmedHours) },
      { label: 'Confirmed pay', value: report.summary.compensationVisible ? fmtMoney(report.summary.confirmedPayCents) : 'Restricted' },
      { label: 'Needs review', value: String(report.summary.exceptionCount) },
    ],
    incompleteData: report.incompleteData,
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

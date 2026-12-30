import {
  buildReportCsv,
  daysBetweenIsoDays,
  isIsoDay,
  resolveReportPeriod,
  type ReportPeriodSpec,
  type ResolvedReportPeriod,
} from './reporting-contract'
import {
  buildPayrollReport,
  type PayrollSourceOccurrence,
  type TeacherPayTerm,
} from './reporting-payroll'
import {
  buildTuitionReport,
  type TuitionSourceSubscription,
} from './reporting-tuition'

export type ProgramMarginRow = {
  programName: string
  projectedTuitionCents: number
  /** Null whenever any scheduled occurrence in this program is missing verified teaching cost data. */
  directTeachingCostCents: number | null
  /** Projected tuition minus direct teaching cost — labeled Estimated contribution, never net profit. */
  estimatedContributionCents: number | null
  /** Null whenever projectedTuitionCents <= 0 or directTeachingCostCents is unknown. */
  contributionPercent: number | null
  marginDefinitive: boolean
  activeSubscriptionCount: number
  scheduledLessonCount: number
  missingCostLessonCount: number
}

export type ProgramMarginReportResult = {
  tenantId: string
  forecastWindow: ResolvedReportPeriod
  assumptions: string[]
  summary: {
    projectedTuitionCents: number
    directTeachingCostCents: number | null
    estimatedContributionCents: number | null
    contributionPercent: number | null
    allCostsVerified: boolean
    missingCostLessonCount: number
  }
  rows: ProgramMarginRow[]
  incompleteData: string[]
}

/**
 * Estimates per-program contribution (projected tuition less direct teaching costs) over a
 * forecast window, kept strictly separate from actual collections and never labeled net profit.
 * Shared class teaching costs are counted once per occurrence; missing cost data prevents
 * producing a definitive margin.
 */
export function buildProgramMarginReport(
  subscriptions: readonly TuitionSourceSubscription[],
  scheduledOccurrences: readonly PayrollSourceOccurrence[],
  payTerms: readonly TeacherPayTerm[],
  options: {
    tenantId: string
    period?: ReportPeriodSpec
    now?: Date
    today?: string
    timeZone?: string | null
  },
): ProgramMarginReportResult {
  const forecastWindow = resolveReportPeriod(options.period ?? { preset: 'this-month' }, {
    now: options.now,
    today: options.today,
    timeZone: options.timeZone,
  })

  const spanDays = Math.max(1, (daysBetweenIsoDays(forecastWindow.from, forecastWindow.to) ?? 29) + 1)
  // Scale monthly recurring tuition cleanly to the selected forecast window length (30.4375 days/month).
  const monthsFactor = Math.round((spanDays / 30.4375) * 10000) / 10000

  const tuition = buildTuitionReport(subscriptions, {
    tenantId: options.tenantId,
    period: { preset: 'custom', from: forecastWindow.from, to: forecastWindow.to },
    today: forecastWindow.today,
    timeZone: forecastWindow.timeZone,
  })

  const payroll = buildPayrollReport(scheduledOccurrences, payTerms, {
    tenantId: options.tenantId,
    includeCompensation: true,
    period: { preset: 'custom', from: forecastWindow.from, to: forecastWindow.to },
    today: forecastWindow.today,
    timeZone: forecastWindow.timeZone,
  })

  type ProgramAcc = {
    programName: string
    projectedTuitionCents: number
    activeSubscriptionCount: number
    directCostSumCents: number
    scheduledLessonCount: number
    missingCostLessonCount: number
    seenOccurrences: Set<string>
  }

  const byProgram = new Map<string, ProgramAcc>()
  const ensure = (name: string): ProgramAcc => {
    const key = name.trim() || 'Lesson plan'
    const existing = byProgram.get(key)
    if (existing) return existing
    const created: ProgramAcc = {
      programName: key,
      projectedTuitionCents: 0,
      activeSubscriptionCount: 0,
      directCostSumCents: 0,
      scheduledLessonCount: 0,
      missingCostLessonCount: 0,
      seenOccurrences: new Set(),
    }
    byProgram.set(key, created)
    return created
  }

  for (const sub of tuition.rows) {
    if (sub.historyIncomplete || sub.movement === 'scheduled-future') continue
    if (sub.closingStatus !== 'active' || sub.closingMonthlyCents === null) continue
    const acc = ensure(sub.programName)
    acc.activeSubscriptionCount += 1
    acc.projectedTuitionCents += Math.round(sub.closingMonthlyCents * monthsFactor)
  }

  // Deduplicate shared class occurrences by occurrenceId so shared teaching costs count once.
  for (const teacher of payroll.rows) {
    for (const occ of teacher.occurrences) {
      const acc = ensure(occ.programName)
      if (acc.seenOccurrences.has(occ.occurrenceId)) continue
      acc.seenOccurrences.add(occ.occurrenceId)
      acc.scheduledLessonCount += 1
      if (occ.exception !== null || occ.confirmedPayCents === null) {
        acc.missingCostLessonCount += 1
      } else {
        acc.directCostSumCents += occ.confirmedPayCents
      }
    }
  }

  const rows: ProgramMarginRow[] = [...byProgram.values()]
    .map(acc => {
      const hasMissingCost = acc.missingCostLessonCount > 0 || (acc.activeSubscriptionCount > 0 && acc.scheduledLessonCount === 0)
      const directTeachingCostCents = hasMissingCost ? null : acc.directCostSumCents
      const estimatedContributionCents = directTeachingCostCents !== null
        ? acc.projectedTuitionCents - directTeachingCostCents
        : null
      const contributionPercent = estimatedContributionCents !== null && acc.projectedTuitionCents > 0
        ? Math.round((estimatedContributionCents / acc.projectedTuitionCents) * 1000) / 10
        : null
      return {
        programName: acc.programName,
        projectedTuitionCents: acc.projectedTuitionCents,
        directTeachingCostCents,
        estimatedContributionCents,
        contributionPercent,
        marginDefinitive: !hasMissingCost,
        activeSubscriptionCount: acc.activeSubscriptionCount,
        scheduledLessonCount: acc.scheduledLessonCount,
        missingCostLessonCount: acc.missingCostLessonCount,
      }
    })
    .sort((a, b) => b.projectedTuitionCents - a.projectedTuitionCents || a.programName.localeCompare(b.programName))

  const projectedTuitionCents = rows.reduce((s, r) => s + r.projectedTuitionCents, 0)
  const missingCostLessonCount = rows.reduce((s, r) => s + r.missingCostLessonCount, 0)
  const allCostsVerified = rows.length > 0 && rows.every(r => r.marginDefinitive)
  const directTeachingCostCents = allCostsVerified
    ? rows.reduce((s, r) => s + (r.directTeachingCostCents ?? 0), 0)
    : null
  const estimatedContributionCents = directTeachingCostCents !== null
    ? projectedTuitionCents - directTeachingCostCents
    : null
  const contributionPercent = estimatedContributionCents !== null && projectedTuitionCents > 0
    ? Math.round((estimatedContributionCents / projectedTuitionCents) * 1000) / 10
    : null

  const incompleteData: string[] = [...tuition.incompleteData, ...payroll.incompleteData]
  if (!allCostsVerified && rows.length > 0) {
    incompleteData.push('Missing direct teaching cost data prevents a definitive contribution estimate')
  }

  const assumptions = [
    `Forecast window: ${forecastWindow.from} to ${forecastWindow.to} (${spanDays} days, ${forecastWindow.timeZone})`,
    'Projected tuition uses verified active subscription rates separate from actual collections',
    'Direct teaching cost counts each scheduled class once regardless of roster size',
    'Estimated contribution excludes studio overhead and is distinct from net profit',
  ]
  if (!isIsoDay(forecastWindow.from)) assumptions.push('Fallback window applied')

  return {
    tenantId: options.tenantId,
    forecastWindow,
    assumptions,
    summary: {
      projectedTuitionCents,
      directTeachingCostCents,
      estimatedContributionCents,
      contributionPercent,
      allCostsVerified,
      missingCostLessonCount,
    },
    rows,
    incompleteData,
  }
}

function centsToUsdPlain(cents: number | null): string {
  if (cents === null || !Number.isSafeInteger(cents)) return 'Unavailable'
  return (cents / 100).toFixed(2)
}

export function exportProgramMarginCsv(result: ProgramMarginReportResult): string {
  const rows = result.rows.map(r => [
    r.programName,
    String(r.activeSubscriptionCount),
    String(r.scheduledLessonCount),
    centsToUsdPlain(r.projectedTuitionCents),
    centsToUsdPlain(r.directTeachingCostCents),
    centsToUsdPlain(r.estimatedContributionCents),
    r.contributionPercent !== null ? `${r.contributionPercent}%` : 'Unavailable',
    r.marginDefinitive ? 'Verified' : 'Incomplete cost data',
  ])

  return buildReportCsv(
    {
      report: 'Program estimated contribution',
      mode: 'detail',
      period: result.forecastWindow,
      filters: {},
      units: 'USD forecast (separate from actual collections)',
      incompleteData: result.incompleteData,
      totalMatchingRows: result.rows.length,
    },
    [
      'Program',
      'Active Subscriptions',
      'Scheduled Lessons',
      'Projected Tuition (USD)',
      'Direct Teaching Cost (USD)',
      'Estimated Contribution (USD)',
      'Contribution %',
      'Cost Status',
    ],
    rows,
  )
}

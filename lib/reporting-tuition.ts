import {
  buildReportCsv,
  isIsoDay,
  resolveReportPeriod,
  type ReportPeriodSpec,
  type ResolvedReportPeriod,
} from './reporting-contract'
import type { CustomKpiCardConfig, ReportKpiMetricDefinition, ReportKpiPreset } from './reporting-kpi-cards'
import type { PaymentsAccountHolder } from './reporting-payments'

export type TuitionCadence = 'Monthly' | 'Weekly' | 'Every two weeks'

export type TuitionFreezeInterval = {
  startsOn: string
  returnsOn: string
  reason?: string | null
}

export type TuitionRateTerm = {
  startsOn: string
  endsBefore?: string | null
  cadence: TuitionCadence
  rateCents: number
  planName?: string | null
}

export type TuitionSourceSubscription = {
  tenantId: string
  enrollmentId: string
  accountId: string | null
  accountName: string
  holders: PaymentsAccountHolder[]
  studentId: string
  studentPersonId?: string | null
  studentName: string
  programName: string
  instrument?: string | null
  instructorName?: string | null
  /** Verified effective start date (from operational_enrollment_lifecycles or contact_billing_terms). */
  startsOn?: string | null
  /** Verified effective end date (inclusive last active date, or null if ongoing). */
  endsOn?: string | null
  /** Verified freeze/pause intervals (half-open [startsOn, returnsOn)). */
  freezes?: TuitionFreezeInterval[]
  /** Verified billing terms over time (supports effective price changes). */
  terms?: TuitionRateTerm[]
  /** Whether authoritative lifecycle/billing terms are complete. */
  historyComplete?: boolean
}

export type SubscriptionMovement =
  | 'active'
  | 'started'
  | 'paused'
  | 'returned'
  | 'ended'
  | 'price-changed'
  | 'scheduled-future'
  | 'incomplete'

export type TuitionFilters = {
  movement?: SubscriptionMovement | ''
  instrument?: string
  program?: string
  instructor?: string
  search?: string
}

export type TuitionSortKey = 'effectiveDate' | 'monthlyTuition' | 'holderName' | 'program'

export type TuitionReportRow = {
  enrollmentId: string
  accountId: string | null
  holderName: string
  holderPersonId: string | null
  coHolders: { id: string; name: string }[]
  studentId: string
  studentName: string
  programName: string
  instrument: string | null
  instructorName: string | null
  cadence: TuitionCadence | null
  openingStatus: 'active' | 'paused' | 'inactive' | 'unknown'
  closingStatus: 'active' | 'paused' | 'inactive' | 'unknown'
  movement: SubscriptionMovement
  movementLabel: string
  movementTone: 'success' | 'neutral' | 'warning' | 'error' | 'info'
  openingMonthlyCents: number | null
  closingMonthlyCents: number | null
  netChangeCents: number | null
  effectiveDate: string | null
  futureChangeLabel: string | null
  historyIncomplete: boolean
}

export type TuitionReconciliation = {
  openingSubscriptions: number
  startedSubscriptions: number
  returnedSubscriptions: number
  pausedSubscriptions: number
  endedSubscriptions: number
  closingSubscriptions: number
  openingMonthlyCents: number
  startedMonthlyCents: number
  returnedMonthlyCents: number
  priceChangeDeltaCents: number
  pausedMonthlyCents: number
  endedMonthlyCents: number
  closingMonthlyCents: number
  netMonthlyChangeCents: number
}

export type TuitionStudentCohort = {
  openingUniqueStudents: number
  retainedUniqueStudents: number
  closingUniqueStudents: number
  /** Null whenever openingUniqueStudents is 0. */
  retentionPercent: number | null
}

export type TuitionReportSummary = {
  reconciliation: TuitionReconciliation
  cohort: TuitionStudentCohort
  pausedAtCloseCount: number
  scheduledFutureCount: number
  scheduledFutureMonthlyCents: number
  incompleteHistoryCount: number
}

export type TuitionReportResult = {
  tenantId: string
  period: ResolvedReportPeriod
  filters: Required<TuitionFilters>
  summary: TuitionReportSummary
  rows: TuitionReportRow[]
  availableInstruments: string[]
  availablePrograms: string[]
  availableInstructors: string[]
  incompleteData: string[]
}

export const TUITION_KPI_CATALOG: readonly ReportKpiMetricDefinition[] = [
  { id: 'monthlyRecurringTuition', defaultLabel: 'Monthly recurring tuition', format: 'currency', allowedFilterKeys: ['instrument', 'program', 'instructor'] },
  { id: 'netTuitionChange', defaultLabel: 'Net tuition change', format: 'signed-currency', allowedFilterKeys: ['instrument', 'program', 'instructor'] },
  { id: 'activeStudents', defaultLabel: 'Active students', format: 'count', allowedFilterKeys: ['instrument', 'program', 'instructor'] },
  { id: 'studentRetention', defaultLabel: 'Student retention', format: 'percent', allowedFilterKeys: ['instrument', 'program', 'instructor'] },
  { id: 'activeSubscriptions', defaultLabel: 'Active subscriptions', format: 'count', allowedFilterKeys: ['instrument', 'program', 'instructor'] },
  { id: 'starts', defaultLabel: 'New starts', format: 'count', emphasis: 'success', allowedFilterKeys: ['instrument', 'program', 'instructor'] },
  { id: 'cancellations', defaultLabel: 'Ended subscriptions', format: 'count', emphasis: 'error', allowedFilterKeys: ['instrument', 'program', 'instructor'] },
  { id: 'pausedSubscriptions', defaultLabel: 'Paused subscriptions', format: 'count', allowedFilterKeys: ['instrument', 'program', 'instructor'] },
  { id: 'scheduledFuture', defaultLabel: 'Scheduled future changes', format: 'count', allowedFilterKeys: ['instrument', 'program', 'instructor'] },
]

export const TUITION_DEFAULT_KPI_CARDS: CustomKpiCardConfig[] = [
  { id: 'tuition-slot-1', metricId: 'monthlyRecurringTuition', label: 'Monthly recurring tuition' },
  { id: 'tuition-slot-2', metricId: 'netTuitionChange', label: 'Net tuition change' },
  { id: 'tuition-slot-3', metricId: 'activeStudents', label: 'Active students' },
]

export const TUITION_KPI_PRESETS: readonly ReportKpiPreset[] = [
  { id: 'tuition-slot-1', metricId: 'monthlyRecurringTuition', label: 'Monthly recurring tuition', description: 'Active monthly tuition at period close' },
  { id: 'tuition-slot-2', metricId: 'netTuitionChange', label: 'Net tuition change', description: 'Net monthly change over the period' },
  { id: 'tuition-slot-3', metricId: 'activeStudents', label: 'Active students', description: 'Unique active students at period close' },
  { id: 'tuition-preset-retention', metricId: 'studentRetention', label: 'Student retention', description: 'Share of opening students still active' },
  { id: 'tuition-preset-starts', metricId: 'starts', label: 'New starts', description: 'Subscriptions started in this period' },
  { id: 'tuition-preset-ended', metricId: 'cancellations', label: 'Ended subscriptions', description: 'Subscriptions ended in this period' },
]

/**
 * Normalizes a verified billing rate into a monthly recurring equivalent using exact
 * calendar factors (Weekly = 52/12, Every two weeks = 26/12, Monthly = 1).
 */
export function normalizeToMonthlyCents(rateCents: number, cadence: TuitionCadence): number {
  if (cadence === 'Monthly') return rateCents
  if (cadence === 'Weekly') return Math.round((rateCents * 52) / 12)
  return Math.round((rateCents * 26) / 12)
}

function isFrozenOn(freezes: readonly TuitionFreezeInterval[], day: string): boolean {
  return freezes.some(f => isIsoDay(f.startsOn) && isIsoDay(f.returnsOn) && day >= f.startsOn && day < f.returnsOn)
}

function statusOnDate(
  startsOn: string,
  endsOn: string | null,
  freezes: readonly TuitionFreezeInterval[],
  day: string,
): 'active' | 'paused' | 'inactive' {
  if (day < startsOn) return 'inactive'
  if (endsOn && day > endsOn) return 'inactive'
  if (isFrozenOn(freezes, day)) return 'paused'
  return 'active'
}

function effectiveMonthlyRateOnDate(terms: readonly TuitionRateTerm[], day: string): { monthlyCents: number; cadence: TuitionCadence } | null {
  const sorted = [...terms]
    .filter(t => isIsoDay(t.startsOn) && Number.isSafeInteger(t.rateCents) && t.rateCents >= 0)
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn))
  if (sorted.length === 0) return null

  const active = sorted.filter(t => t.startsOn <= day && (!t.endsBefore || !isIsoDay(t.endsBefore) || day < t.endsBefore))
  const chosen = active[active.length - 1] ?? null
  if (!chosen) return null
  return {
    monthlyCents: normalizeToMonthlyCents(chosen.rateCents, chosen.cadence),
    cadence: chosen.cadence,
  }
}

function resolveHierarchy(sub: TuitionSourceSubscription): {
  holderName: string
  holderPersonId: string | null
  coHolders: { id: string; name: string }[]
} {
  const valid = sub.holders.filter(h => h.name && h.name.trim())
  const primary = valid.find(h => h.isPrimary) ?? valid[0] ?? null
  const holderName = primary ? primary.name.trim() : (sub.accountName.trim() || sub.studentName.trim() || 'Account holder')
  const holderPersonId = primary ? primary.id : null
  const coHolders = valid
    .filter(h => !primary || h.id !== primary.id)
    .map(h => ({ id: h.id, name: h.name.trim() }))
  return { holderName, holderPersonId, coHolders }
}

function movementMeta(movement: SubscriptionMovement): {
  label: string
  tone: 'success' | 'neutral' | 'warning' | 'error' | 'info'
} {
  switch (movement) {
    case 'active':
      return { label: 'Active', tone: 'neutral' }
    case 'started':
      return { label: 'Started', tone: 'success' }
    case 'returned':
      return { label: 'Returned', tone: 'success' }
    case 'paused':
      return { label: 'Paused', tone: 'warning' }
    case 'ended':
      return { label: 'Ended', tone: 'error' }
    case 'price-changed':
      return { label: 'Price changed', tone: 'info' }
    case 'scheduled-future':
      return { label: 'Scheduled future', tone: 'info' }
    case 'incomplete':
      return { label: 'Incomplete history', tone: 'warning' }
  }
}

export function buildTuitionReport(
  subscriptions: readonly TuitionSourceSubscription[],
  options: {
    tenantId: string
    period?: ReportPeriodSpec
    filters?: TuitionFilters
    sort?: { key: TuitionSortKey; direction: 'asc' | 'desc' }
    now?: Date
    today?: string
    timeZone?: string | null
  },
): TuitionReportResult {
  const period = resolveReportPeriod(options.period ?? { preset: 'this-month' }, {
    now: options.now,
    today: options.today,
    timeZone: options.timeZone,
  })
  const filters: Required<TuitionFilters> = {
    movement: options.filters?.movement ?? '',
    instrument: (options.filters?.instrument ?? '').trim(),
    program: (options.filters?.program ?? '').trim(),
    instructor: (options.filters?.instructor ?? '').trim(),
    search: (options.filters?.search ?? '').trim(),
  }

  const seenEnrollments = new Set<string>()
  const availableInstruments = new Set<string>()
  const availablePrograms = new Set<string>()
  const availableInstructors = new Set<string>()
  const allRows: TuitionReportRow[] = []

  for (const sub of subscriptions) {
    if (sub.tenantId !== options.tenantId) continue
    if (seenEnrollments.has(sub.enrollmentId)) continue
    seenEnrollments.add(sub.enrollmentId)

    const programName = sub.programName.trim() || 'Lesson plan'
    const instrument = sub.instrument?.trim() || null
    const instructorName = sub.instructorName?.trim() || null
    availablePrograms.add(programName)
    if (instrument) availableInstruments.add(instrument)
    if (instructorName) availableInstructors.add(instructorName)

    const hierarchy = resolveHierarchy(sub)
    const freezes = (sub.freezes ?? []).filter(f => isIsoDay(f.startsOn) && isIsoDay(f.returnsOn) && f.returnsOn > f.startsOn)
    const terms = sub.terms ?? []

    const startsOn = sub.startsOn && isIsoDay(sub.startsOn) ? sub.startsOn : null
    const endsOn = sub.endsOn && isIsoDay(sub.endsOn) ? sub.endsOn : null

    const openingStatus = startsOn && statusOnDate(startsOn, endsOn, freezes, period.from)
    const closingStatus = startsOn && statusOnDate(startsOn, endsOn, freezes, period.to)

    const openRate = openingStatus === 'active' ? effectiveMonthlyRateOnDate(terms, period.from) : null
    const closeRate = closingStatus === 'active' ? effectiveMonthlyRateOnDate(terms, period.to) : null
    const historyIncomplete = sub.historyComplete === false || !startsOn || terms.length === 0 ||
      (openingStatus === 'active' && !openRate) || (closingStatus === 'active' && !closeRate)
    if (historyIncomplete || !openingStatus || !closingStatus) {
      const meta = movementMeta('incomplete')
      allRows.push({
        enrollmentId: sub.enrollmentId,
        accountId: sub.accountId,
        holderName: hierarchy.holderName,
        holderPersonId: hierarchy.holderPersonId,
        coHolders: hierarchy.coHolders,
        studentId: sub.studentId,
        studentName: sub.studentName.trim() || 'Student',
        programName,
        instrument,
        instructorName,
        cadence: terms[0]?.cadence ?? null,
        openingStatus: 'unknown',
        closingStatus: 'unknown',
        movement: 'incomplete',
        movementLabel: meta.label,
        movementTone: meta.tone,
        openingMonthlyCents: null,
        closingMonthlyCents: null,
        netChangeCents: null,
        effectiveDate: startsOn,
        futureChangeLabel: null,
        historyIncomplete: true,
      })
      continue
    }

    const openingMonthlyCents = openRate ? openRate.monthlyCents : 0
    const closingMonthlyCents = closeRate ? closeRate.monthlyCents : 0

    // Future scheduled changes (strictly after period.to, never folded into actual closing recurring tuition).
    const futureNotes: string[] = []
    if (startsOn > period.to) {
      futureNotes.push(`Starts ${startsOn}`)
    }
    for (const freeze of freezes) {
      if (freeze.startsOn > period.to) futureNotes.push(`Pauses ${freeze.startsOn}`)
      else if (freeze.returnsOn > period.to && closingStatus === 'paused') futureNotes.push(`Returns ${freeze.returnsOn}`)
    }
    if (endsOn && endsOn > period.to) {
      futureNotes.push(`Ends ${endsOn}`)
    }
    const futureChangeLabel = futureNotes.length > 0 ? futureNotes.join(' · ') : null

    // Classify exact single movement between opening and closing (count returning subscriptions once).
    let movement: SubscriptionMovement
    let effectiveDate: string | null = startsOn
    if (startsOn > period.to) {
      movement = 'scheduled-future'
      effectiveDate = startsOn
    } else if (openingStatus === 'inactive' && closingStatus === 'active') {
      movement = 'started'
      effectiveDate = startsOn
    } else if (openingStatus === 'paused' && closingStatus === 'active') {
      movement = 'returned'
      const endedFreeze = freezes.find(f => f.returnsOn > period.from && f.returnsOn <= period.to)
      effectiveDate = endedFreeze?.returnsOn ?? period.to
    } else if (openingStatus === 'active' && closingStatus === 'paused') {
      movement = 'paused'
      const startedFreeze = freezes.find(f => f.startsOn > period.from && f.startsOn <= period.to)
      effectiveDate = startedFreeze?.startsOn ?? period.to
    } else if ((openingStatus === 'active' || openingStatus === 'paused') && closingStatus === 'inactive') {
      movement = 'ended'
      effectiveDate = endsOn ?? period.to
    } else if (openingStatus === 'active' && closingStatus === 'active' && openingMonthlyCents !== closingMonthlyCents) {
      movement = 'price-changed'
      const latestTerm = [...terms]
        .filter(t => isIsoDay(t.startsOn) && t.startsOn > period.from && t.startsOn <= period.to)
        .sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0]
      effectiveDate = latestTerm?.startsOn ?? period.to
    } else if (openingStatus === 'paused' && closingStatus === 'paused') {
      movement = 'paused'
      const currentFreeze = freezes.find(f => period.to >= f.startsOn && period.to < f.returnsOn)
      effectiveDate = currentFreeze?.startsOn ?? startsOn
    } else if (openingStatus === 'active' && closingStatus === 'active') {
      movement = 'active'
      effectiveDate = startsOn
    } else {
      // Ended before period.from and stayed inactive — outside this period's reconciliation.
      continue
    }

    const meta = movementMeta(movement)
    const futureRate = movement === 'scheduled-future' ? effectiveMonthlyRateOnDate(terms, startsOn) : null

    allRows.push({
      enrollmentId: sub.enrollmentId,
      accountId: sub.accountId,
      holderName: hierarchy.holderName,
      holderPersonId: hierarchy.holderPersonId,
      coHolders: hierarchy.coHolders,
      studentId: sub.studentId,
      studentName: sub.studentName.trim() || 'Student',
      programName,
      instrument,
      instructorName,
      cadence: closeRate?.cadence ?? openRate?.cadence ?? futureRate?.cadence ?? terms[0]?.cadence ?? null,
      openingStatus,
      closingStatus,
      movement,
      movementLabel: meta.label,
      movementTone: meta.tone,
      openingMonthlyCents: movement === 'scheduled-future' ? 0 : openingMonthlyCents,
      closingMonthlyCents: movement === 'scheduled-future' ? (futureRate?.monthlyCents ?? 0) : closingMonthlyCents,
      netChangeCents: movement === 'scheduled-future' ? 0 : closingMonthlyCents - openingMonthlyCents,
      effectiveDate,
      futureChangeLabel,
      historyIncomplete: false,
    })
  }

  const filteredRows = allRows.filter(row => {
    if (filters.movement && row.movement !== filters.movement) return false
    if (filters.instrument && (row.instrument ?? '').toLowerCase() !== filters.instrument.toLowerCase()) return false
    if (filters.program && row.programName.toLowerCase() !== filters.program.toLowerCase()) return false
    if (filters.instructor && (row.instructorName ?? '').toLowerCase() !== filters.instructor.toLowerCase()) return false
    if (filters.search) {
      const q = filters.search.toLowerCase()
      const haystack = [
        row.holderName,
        ...row.coHolders.map(h => h.name),
        row.studentName,
        row.programName,
        row.instrument ?? '',
        row.instructorName ?? '',
        row.movementLabel,
      ].join(' ').toLowerCase()
      if (!haystack.includes(q)) return false
    }
    return true
  })

  // Sort full set before pagination.
  const sortSpec = options.sort ?? { key: 'effectiveDate', direction: 'desc' }
  filteredRows.sort((a, b) => {
    const dir = sortSpec.direction === 'asc' ? 1 : -1
    if (sortSpec.key === 'holderName') {
      const cmp = a.holderName.localeCompare(b.holderName)
      if (cmp !== 0) return cmp * dir
    } else if (sortSpec.key === 'program') {
      const cmp = a.programName.localeCompare(b.programName)
      if (cmp !== 0) return cmp * dir
    } else if (sortSpec.key === 'monthlyTuition') {
      const diff = (a.closingMonthlyCents ?? -1) - (b.closingMonthlyCents ?? -1)
      if (diff !== 0) return diff * dir
    } else {
      const aDate = a.effectiveDate ?? ''
      const bDate = b.effectiveDate ?? ''
      const cmp = aDate.localeCompare(bDate)
      if (cmp !== 0) return cmp * dir
    }
    return a.holderName.localeCompare(b.holderName) || a.enrollmentId.localeCompare(b.enrollmentId)
  })

  // Full-set reconciliation & unique-student cohort calculation (independent of pagination).
  let openingSubscriptions = 0
  let startedSubscriptions = 0
  let returnedSubscriptions = 0
  let pausedSubscriptions = 0
  let endedSubscriptions = 0
  let closingSubscriptions = 0
  let openingMonthlyCents = 0
  let startedMonthlyCents = 0
  let returnedMonthlyCents = 0
  let priceChangeDeltaCents = 0
  let pausedMonthlyCents = 0
  let endedMonthlyCents = 0
  let closingMonthlyCents = 0
  let pausedAtCloseCount = 0
  let scheduledFutureCount = 0
  let scheduledFutureMonthlyCents = 0
  let incompleteHistoryCount = 0

  const openingStudents = new Set<string>()
  const closingStudents = new Set<string>()

  for (const row of filteredRows) {
    if (row.historyIncomplete) {
      incompleteHistoryCount += 1
      continue
    }
    if (row.movement === 'scheduled-future') {
      scheduledFutureCount += 1
      scheduledFutureMonthlyCents += row.closingMonthlyCents ?? 0
      continue
    }
    if (row.futureChangeLabel) {
      scheduledFutureCount += 1
    }

    const openAmt = row.openingMonthlyCents ?? 0
    const closeAmt = row.closingMonthlyCents ?? 0

    if (row.openingStatus === 'active') {
      openingSubscriptions += 1
      openingMonthlyCents += openAmt
      openingStudents.add(row.studentId)
    }
    if (row.closingStatus === 'active') {
      closingSubscriptions += 1
      closingMonthlyCents += closeAmt
      closingStudents.add(row.studentId)
    }
    if (row.closingStatus === 'paused') {
      pausedAtCloseCount += 1
    }

    if (row.openingStatus === 'inactive' && row.closingStatus === 'active') {
      startedSubscriptions += 1
      startedMonthlyCents += closeAmt
    } else if (row.openingStatus === 'paused' && row.closingStatus === 'active') {
      returnedSubscriptions += 1
      returnedMonthlyCents += closeAmt
    } else if (row.openingStatus === 'active' && row.closingStatus === 'paused') {
      pausedSubscriptions += 1
      pausedMonthlyCents += openAmt
    } else if (row.openingStatus === 'active' && row.closingStatus === 'inactive') {
      endedSubscriptions += 1
      endedMonthlyCents += openAmt
    } else if (row.openingStatus === 'active' && row.closingStatus === 'active' && closeAmt !== openAmt) {
      priceChangeDeltaCents += closeAmt - openAmt
    }
  }

  let retainedUniqueStudents = 0
  for (const id of openingStudents) {
    if (closingStudents.has(id)) retainedUniqueStudents += 1
  }
  const openingUniqueStudents = openingStudents.size
  const retentionPercent = openingUniqueStudents > 0
    ? Math.round((retainedUniqueStudents / openingUniqueStudents) * 1000) / 10
    : null

  const incompleteData: string[] = []
  if (incompleteHistoryCount > 0) {
    incompleteData.push(`${incompleteHistoryCount} subscription${incompleteHistoryCount === 1 ? '' : 's'} with incomplete lifecycle or billing terms`)
  }

  return {
    tenantId: options.tenantId,
    period,
    filters,
    summary: {
      reconciliation: {
        openingSubscriptions,
        startedSubscriptions,
        returnedSubscriptions,
        pausedSubscriptions,
        endedSubscriptions,
        closingSubscriptions,
        openingMonthlyCents,
        startedMonthlyCents,
        returnedMonthlyCents,
        priceChangeDeltaCents,
        pausedMonthlyCents,
        endedMonthlyCents,
        closingMonthlyCents,
        netMonthlyChangeCents: closingMonthlyCents - openingMonthlyCents,
      },
      cohort: {
        openingUniqueStudents,
        retainedUniqueStudents,
        closingUniqueStudents: closingStudents.size,
        retentionPercent,
      },
      pausedAtCloseCount,
      scheduledFutureCount,
      scheduledFutureMonthlyCents,
      incompleteHistoryCount,
    },
    rows: filteredRows,
    availableInstruments: [...availableInstruments].sort((a, b) => a.localeCompare(b)),
    availablePrograms: [...availablePrograms].sort((a, b) => a.localeCompare(b)),
    availableInstructors: [...availableInstructors].sort((a, b) => a.localeCompare(b)),
    incompleteData,
  }
}

/**
 * Evaluates a single built-in or admin-manufactured custom KPI card strictly from
 * verified Tuition rows (zero invented numbers).
 */
export function evaluateTuitionKpiValue(
  rows: readonly TuitionReportRow[],
  card: CustomKpiCardConfig,
): number | null {
  const scoped = rows.filter(row => {
    if (!card.filterKey || !card.filterValue) return true
    const target = card.filterValue.toLowerCase()
    if (card.filterKey === 'instrument') return (row.instrument ?? '').toLowerCase() === target
    if (card.filterKey === 'program') return row.programName.toLowerCase() === target
    if (card.filterKey === 'instructor') return (row.instructorName ?? '').toLowerCase() === target
    return true
  })

  const complete = scoped.filter(r => !r.historyIncomplete && r.movement !== 'scheduled-future')
  switch (card.metricId) {
    case 'monthlyRecurringTuition':
      return complete.reduce((sum, r) => sum + (r.closingStatus === 'active' ? (r.closingMonthlyCents ?? 0) : 0), 0)
    case 'netTuitionChange':
      return complete.reduce((sum, r) => sum + (r.netChangeCents ?? 0), 0)
    case 'activeStudents':
      return new Set(complete.filter(r => r.closingStatus === 'active').map(r => r.studentId)).size
    case 'studentRetention': {
      const opening = new Set(complete.filter(r => r.openingStatus === 'active').map(r => r.studentId))
      if (opening.size === 0) return null
      const closing = new Set(complete.filter(r => r.closingStatus === 'active').map(r => r.studentId))
      let retained = 0
      for (const id of opening) if (closing.has(id)) retained += 1
      return Math.round((retained / opening.size) * 1000) / 10
    }
    case 'activeSubscriptions':
      return complete.filter(r => r.closingStatus === 'active').length
    case 'starts':
      return complete.filter(r => r.movement === 'started').length
    case 'cancellations':
      return complete.filter(r => r.movement === 'ended').length
    case 'pausedSubscriptions':
      return complete.filter(r => r.closingStatus === 'paused').length
    case 'scheduledFuture':
      return scoped.filter(r => r.movement === 'scheduled-future' || Boolean(r.futureChangeLabel)).length
    default:
      return null
  }
}

function centsToUsdPlain(cents: number | null): string {
  if (cents === null || !Number.isSafeInteger(cents)) return 'Unavailable'
  return (cents / 100).toFixed(2)
}

export function exportTuitionReportCsv(result: TuitionReportResult, mode: 'summary' | 'detail'): string {
  const filterMeta: Record<string, string> = {
    movement: result.filters.movement,
    instrument: result.filters.instrument,
    program: result.filters.program,
    instructor: result.filters.instructor,
    search: result.filters.search,
  }
  const rec = result.summary.reconciliation
  const cohort = result.summary.cohort

  if (mode === 'summary') {
    const rows: (string | number | null)[][] = [
      ['Opening recurring tuition', centsToUsdPlain(rec.openingMonthlyCents), `${rec.openingSubscriptions} subscriptions`],
      ['Started', centsToUsdPlain(rec.startedMonthlyCents), `${rec.startedSubscriptions} subscriptions`],
      ['Returned from pause', centsToUsdPlain(rec.returnedMonthlyCents), `${rec.returnedSubscriptions} subscriptions`],
      ['Price changes (net)', centsToUsdPlain(rec.priceChangeDeltaCents), ''],
      ['Paused', centsToUsdPlain(-rec.pausedMonthlyCents), `${rec.pausedSubscriptions} subscriptions`],
      ['Ended', centsToUsdPlain(-rec.endedMonthlyCents), `${rec.endedSubscriptions} subscriptions`],
      ['Closing recurring tuition', centsToUsdPlain(rec.closingMonthlyCents), `${rec.closingSubscriptions} subscriptions`],
      ['Net tuition change', centsToUsdPlain(rec.netMonthlyChangeCents), ''],
      ['Opening unique students', String(cohort.openingUniqueStudents), 'Starting cohort'],
      ['Retained unique students', String(cohort.retainedUniqueStudents), cohort.retentionPercent !== null ? `${cohort.retentionPercent}%` : 'Unavailable'],
      ['Closing unique students', String(cohort.closingUniqueStudents), ''],
      ['Scheduled future changes', centsToUsdPlain(result.summary.scheduledFutureMonthlyCents), `${result.summary.scheduledFutureCount} scheduled`],
    ]
    return buildReportCsv(
      {
        report: 'Recurring tuition',
        mode: 'summary',
        period: result.period,
        filters: filterMeta,
        units: 'USD monthly equivalent / counts',
        incompleteData: result.incompleteData,
        totalMatchingRows: result.rows.length,
      },
      ['Line', 'Amount / Count', 'Detail'],
      rows,
    )
  }

  const rows: (string | number | null)[][] = result.rows.map(row => [
    row.enrollmentId,
    row.holderName,
    row.studentName,
    row.programName,
    row.instrument ?? '',
    row.instructorName ?? '',
    row.movementLabel,
    row.cadence ?? 'Unavailable',
    centsToUsdPlain(row.openingMonthlyCents),
    centsToUsdPlain(row.closingMonthlyCents),
    centsToUsdPlain(row.netChangeCents),
    row.effectiveDate ?? 'Unavailable',
    row.futureChangeLabel ?? '',
  ])

  return buildReportCsv(
    {
      report: 'Recurring tuition',
      mode: 'detail',
      period: result.period,
      filters: filterMeta,
      units: 'USD monthly equivalent',
      incompleteData: result.incompleteData,
      totalMatchingRows: result.rows.length,
    },
    [
      'Enrollment ID',
      'Account Holder',
      'Student',
      'Program',
      'Instrument',
      'Instructor',
      'Change',
      'Cadence',
      'Opening Monthly (USD)',
      'Closing Monthly (USD)',
      'Net Change (USD)',
      'Effective Date',
      'Scheduled Future Change',
    ],
    rows,
  )
}

import {
  buildReportCsv,
  isIsoDay,
  resolveReportPeriod,
  toSchoolLocalDay,
  type ReportPeriodSpec,
  type ResolvedReportPeriod,
} from './reporting-contract'
import type { CustomKpiCardConfig, ReportKpiMetricDefinition, ReportKpiPreset } from './reporting-kpi-cards'

export type PayTermBasis = 'hourly' | 'per-lesson'

export type TeacherPayTerm = {
  id: string
  teacherPersonId: string
  effectiveFrom: string
  endsBefore?: string | null
  basis: PayTermBasis
  /** USD minor units per hour (hourly) or per lesson (per-lesson). */
  rateCents: number
  programName?: string | null
}

export type PayrollSourceOccurrence = {
  tenantId: string
  occurrenceId: string
  lessonDate: string
  durationMinutes: number
  programName: string
  instrument?: string | null
  assignedTeacherId: string | null
  assignedTeacherName: string | null
  /** Who actually taught the lesson (may differ from assignedTeacherId when covered). */
  actualTeacherId: string | null
  actualTeacherName: string | null
  /** Authoritative cover approval from Calendar › ODE-20 when actual !== assigned. */
  coverApproved?: boolean | null
  occurrenceStatus: 'confirmed' | 'cancelled'
  /** Number of students on roster — never multiplies teaching hours. */
  rosterSize?: number
  /** Verified teaching evidence (attendance marked, or completed non-cancelled lesson). */
  teachingConfirmed?: boolean
  /** Optional conflict/duplicate markers from upstream corrections. */
  conflictingRecord?: boolean
  claimId?: string | null
}

export type PayrollExceptionKind =
  | 'missing_rate'
  | 'unconfirmed_coverage'
  | 'conflicting_record'
  | 'duplicate_claim'

export type PayrollOccurrenceTrace = {
  occurrenceId: string
  lessonDate: string
  programName: string
  instrument: string | null
  durationMinutes: number
  rosterSize: number
  assignedTeacherId: string | null
  assignedTeacherName: string | null
  actualTeacherId: string | null
  actualTeacherName: string | null
  isCover: boolean
  coverApproved: boolean | null
  exception: PayrollExceptionKind | null
  exceptionLabel: string | null
  /** Null when compensation is hidden or exception prevents confirmation. */
  confirmedPayCents: number | null
  appliedRateCents: number | null
  appliedBasis: PayTermBasis | null
}

export type PayrollTeacherRow = {
  teacherId: string
  teacherName: string
  confirmedMinutes: number
  confirmedHours: number
  confirmedLessonCount: number
  coveredLessonCount: number
  /** Null when compensation permission is absent or any lesson is missing a rate. */
  confirmedPayCents: number | null
  missingRateCount: number
  unconfirmedCoverageCount: number
  conflictingCount: number
  duplicateClaimCount: number
  exceptionCount: number
  occurrences: PayrollOccurrenceTrace[]
}

export type PayrollFilters = {
  teacher?: string
  onlyExceptions?: boolean
  onlyCovers?: boolean
  search?: string
}

export type PayrollSortKey = 'teacherName' | 'confirmedMinutes' | 'confirmedPay' | 'exceptions'

export type PayrollReportSummary = {
  confirmedMinutes: number
  confirmedHours: number
  confirmedLessonCount: number
  /** Null when compensation is hidden or missing rates prevent a confirmed total. */
  confirmedPayCents: number | null
  compensationVisible: boolean
  exceptionCount: number
  missingRateCount: number
  unconfirmedCoverageCount: number
  conflictingCount: number
  duplicateClaimCount: number
  coveredLessonCount: number
}

export type PayrollReportResult = {
  tenantId: string
  period: ResolvedReportPeriod
  filters: Required<PayrollFilters>
  summary: PayrollReportSummary
  rows: PayrollTeacherRow[]
  availableTeachers: string[]
  incompleteData: string[]
}

export const PAYROLL_KPI_CATALOG: readonly ReportKpiMetricDefinition[] = [
  { id: 'confirmedHours', defaultLabel: 'Confirmed hours', format: 'count' },
  { id: 'confirmedPay', defaultLabel: 'Confirmed pay', format: 'currency' },
  { id: 'exceptions', defaultLabel: 'Needs review', format: 'count', emphasis: 'error' },
  { id: 'coveredLessons', defaultLabel: 'Covered lessons', format: 'count' },
  { id: 'missingRates', defaultLabel: 'Missing pay rates', format: 'count', emphasis: 'error' },
]

export const PAYROLL_DEFAULT_KPI_CARDS: CustomKpiCardConfig[] = [
  { id: 'payroll-slot-1', metricId: 'confirmedHours', label: 'Confirmed hours' },
  { id: 'payroll-slot-2', metricId: 'confirmedPay', label: 'Confirmed pay' },
  { id: 'payroll-slot-3', metricId: 'exceptions', label: 'Needs review' },
]

export const PAYROLL_KPI_PRESETS: readonly ReportKpiPreset[] = [
  { id: 'payroll-slot-1', metricId: 'confirmedHours', label: 'Confirmed hours', description: 'Verified teaching hours ready for payroll' },
  { id: 'payroll-slot-2', metricId: 'confirmedPay', label: 'Confirmed pay', description: 'Verified teacher pay for confirmed lessons' },
  { id: 'payroll-slot-3', metricId: 'exceptions', label: 'Needs review', description: 'Missing rates, pending covers, or conflicts' },
  { id: 'payroll-preset-covers', metricId: 'coveredLessons', label: 'Covered lessons', description: 'Approved substitute lessons taught' },
  { id: 'payroll-preset-missing-rates', metricId: 'missingRates', label: 'Missing pay rates', description: 'Scheduled lessons missing an effective rate' },
]

function exceptionLabel(kind: PayrollExceptionKind | null): string | null {
  switch (kind) {
    case 'missing_rate':
      return 'Missing pay rate'
    case 'unconfirmed_coverage':
      return 'Unconfirmed coverage'
    case 'conflicting_record':
      return 'Conflicting record'
    case 'duplicate_claim':
      return 'Duplicate claim'
    default:
      return null
  }
}

function findEffectivePayTerm(
  terms: readonly TeacherPayTerm[],
  teacherId: string,
  lessonDate: string,
  programName: string,
): TeacherPayTerm | null {
  const candidates = terms.filter(t =>
    t.teacherPersonId === teacherId
    && isIsoDay(t.effectiveFrom)
    && t.effectiveFrom <= lessonDate
    && (!t.endsBefore || !isIsoDay(t.endsBefore) || lessonDate < t.endsBefore)
    && Number.isSafeInteger(t.rateCents)
    && t.rateCents >= 0,
  )
  if (candidates.length === 0) return null
  const programSpecific = candidates
    .filter(t => t.programName && t.programName.trim().toLowerCase() === programName.trim().toLowerCase())
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
  if (programSpecific.length > 0) return programSpecific[0]
  const general = candidates
    .filter(t => !t.programName || !t.programName.trim())
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
  return general[0] ?? null
}

function computePayCents(term: TeacherPayTerm, durationMinutes: number): number {
  if (term.basis === 'per-lesson') return term.rateCents
  return Math.round((term.rateCents * durationMinutes) / 60)
}

export function buildPayrollReport(
  occurrences: readonly PayrollSourceOccurrence[],
  payTerms: readonly TeacherPayTerm[],
  options: {
    tenantId: string
    includeCompensation: boolean
    period?: ReportPeriodSpec
    filters?: PayrollFilters
    sort?: { key: PayrollSortKey; direction: 'asc' | 'desc' }
    now?: Date
    today?: string
    timeZone?: string | null
  },
): PayrollReportResult {
  const period = resolveReportPeriod(options.period ?? { preset: 'last-30-days' }, {
    now: options.now,
    today: options.today,
    timeZone: options.timeZone,
  })
  const filters: Required<PayrollFilters> = {
    teacher: (options.filters?.teacher ?? '').trim(),
    onlyExceptions: Boolean(options.filters?.onlyExceptions),
    onlyCovers: Boolean(options.filters?.onlyCovers),
    search: (options.filters?.search ?? '').trim(),
  }

  // Deduplicate occurrences so multi-student classes or duplicate claims never multiply hours.
  const seenOccurrenceTeacher = new Map<string, string>()
  const duplicateOccurrenceIds = new Set<string>()
  const tracesByTeacher = new Map<string, { teacherId: string; teacherName: string; traces: PayrollOccurrenceTrace[] }>()
  const availableTeachers = new Set<string>()

  for (const occ of occurrences) {
    if (occ.tenantId !== options.tenantId) continue
    if (occ.occurrenceStatus === 'cancelled') continue
    const lessonDay = toSchoolLocalDay(occ.lessonDate, period.timeZone)
    if (!lessonDay || lessonDay < period.from || lessonDay > period.to) continue
    if (!Number.isFinite(occ.durationMinutes) || occ.durationMinutes <= 0) continue

    const actualId = occ.actualTeacherId || occ.assignedTeacherId || 'unassigned'
    const actualName = (occ.actualTeacherName || occ.assignedTeacherName || 'Unassigned teacher').trim()
    availableTeachers.add(actualName)

    const priorTeacher = seenOccurrenceTeacher.get(occ.occurrenceId)
    let exception: PayrollExceptionKind | null = null
    if (priorTeacher !== undefined) {
      if (priorTeacher === actualId) {
        // Multi-student class rows for the same occurrence & teacher: count hours ONCE.
        continue
      }
      // Two different teachers claiming the exact same occurrence -> duplicate claim exception.
      exception = 'duplicate_claim'
      duplicateOccurrenceIds.add(occ.occurrenceId)
    } else {
      seenOccurrenceTeacher.set(occ.occurrenceId, actualId)
    }

    const isCover = Boolean(occ.assignedTeacherId && occ.actualTeacherId && occ.assignedTeacherId !== occ.actualTeacherId)
    if (!exception && occ.conflictingRecord) {
      exception = 'conflicting_record'
    } else if (!exception && isCover && occ.coverApproved !== true) {
      exception = 'unconfirmed_coverage'
    }

    const term = !exception ? findEffectivePayTerm(payTerms, actualId, lessonDay, occ.programName) : null
    if (!exception && !term) {
      exception = 'missing_rate'
    }

    const payCents = !exception && term && options.includeCompensation
      ? computePayCents(term, occ.durationMinutes)
      : null

    const trace: PayrollOccurrenceTrace = {
      occurrenceId: occ.occurrenceId,
      lessonDate: lessonDay,
      programName: occ.programName.trim() || 'Lesson',
      instrument: occ.instrument?.trim() || null,
      durationMinutes: occ.durationMinutes,
      rosterSize: Math.max(1, occ.rosterSize ?? 1),
      assignedTeacherId: occ.assignedTeacherId,
      assignedTeacherName: occ.assignedTeacherName,
      actualTeacherId: occ.actualTeacherId,
      actualTeacherName: occ.actualTeacherName,
      isCover,
      coverApproved: isCover ? (occ.coverApproved ?? null) : null,
      exception,
      exceptionLabel: exceptionLabel(exception),
      confirmedPayCents: payCents,
      appliedRateCents: options.includeCompensation && term ? term.rateCents : null,
      appliedBasis: options.includeCompensation && term ? term.basis : null,
    }

    const bucket = tracesByTeacher.get(actualId) ?? { teacherId: actualId, teacherName: actualName, traces: [] }
    bucket.traces.push(trace)
    tracesByTeacher.set(actualId, bucket)
  }

  // Also flag the first teacher's trace when a second teacher submitted a duplicate claim on the same occurrence.
  if (duplicateOccurrenceIds.size > 0) {
    for (const bucket of tracesByTeacher.values()) {
      for (const trace of bucket.traces) {
        if (duplicateOccurrenceIds.has(trace.occurrenceId) && trace.exception !== 'duplicate_claim') {
          trace.exception = 'duplicate_claim'
          trace.exceptionLabel = exceptionLabel('duplicate_claim')
          trace.confirmedPayCents = null
        }
      }
    }
  }

  const allRows: PayrollTeacherRow[] = [...tracesByTeacher.values()].map(bucket => {
    let confirmedMinutes = 0
    let confirmedLessonCount = 0
    let coveredLessonCount = 0
    let confirmedPaySum = 0
    let missingRateCount = 0
    let unconfirmedCoverageCount = 0
    let conflictingCount = 0
    let duplicateClaimCount = 0

    for (const trace of bucket.traces) {
      if (trace.isCover) coveredLessonCount += 1
      if (trace.exception === 'missing_rate') {
        missingRateCount += 1
        // Teaching hours are still verified even when pay rate is missing; pay stays unconfirmed.
        confirmedMinutes += trace.durationMinutes
        confirmedLessonCount += 1
      } else if (trace.exception === 'unconfirmed_coverage') {
        unconfirmedCoverageCount += 1
      } else if (trace.exception === 'conflicting_record') {
        conflictingCount += 1
      } else if (trace.exception === 'duplicate_claim') {
        duplicateClaimCount += 1
      } else {
        confirmedMinutes += trace.durationMinutes
        confirmedLessonCount += 1
        if (trace.confirmedPayCents !== null) confirmedPaySum += trace.confirmedPayCents
      }
    }

    const exceptionCount = missingRateCount + unconfirmedCoverageCount + conflictingCount + duplicateClaimCount
    const confirmedPayCents = !options.includeCompensation
      ? null
      : (missingRateCount > 0 && confirmedPaySum === 0)
        ? null
        : confirmedPaySum

    return {
      teacherId: bucket.teacherId,
      teacherName: bucket.teacherName,
      confirmedMinutes,
      confirmedHours: Math.round((confirmedMinutes / 60) * 100) / 100,
      confirmedLessonCount,
      coveredLessonCount,
      confirmedPayCents,
      missingRateCount,
      unconfirmedCoverageCount,
      conflictingCount,
      duplicateClaimCount,
      exceptionCount,
      occurrences: bucket.traces.sort((a, b) => b.lessonDate.localeCompare(a.lessonDate)),
    }
  })

  const filteredRows = allRows.filter(row => {
    if (filters.teacher && row.teacherName.toLowerCase() !== filters.teacher.toLowerCase()) return false
    if (filters.onlyExceptions && row.exceptionCount === 0) return false
    if (filters.onlyCovers && row.coveredLessonCount === 0) return false
    if (filters.search) {
      const q = filters.search.toLowerCase()
      const hay = [
        row.teacherName,
        ...row.occurrences.map(o => `${o.programName} ${o.exceptionLabel ?? ''}`),
      ].join(' ').toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  const sortSpec = options.sort ?? { key: 'confirmedMinutes', direction: 'desc' }
  filteredRows.sort((a, b) => {
    const dir = sortSpec.direction === 'asc' ? 1 : -1
    if (sortSpec.key === 'teacherName') return a.teacherName.localeCompare(b.teacherName) * dir
    if (sortSpec.key === 'confirmedPay') return ((a.confirmedPayCents ?? -1) - (b.confirmedPayCents ?? -1)) * dir
    if (sortSpec.key === 'exceptions') return (a.exceptionCount - b.exceptionCount) * dir
    return (a.confirmedMinutes - b.confirmedMinutes) * dir
  })

  let confirmedMinutes = 0
  let confirmedLessonCount = 0
  let confirmedPaySum = 0
  let anyKnownPay = false
  let missingRateCount = 0
  let unconfirmedCoverageCount = 0
  let conflictingCount = 0
  let duplicateClaimCount = 0
  let coveredLessonCount = 0

  for (const row of filteredRows) {
    confirmedMinutes += row.confirmedMinutes
    confirmedLessonCount += row.confirmedLessonCount
    coveredLessonCount += row.coveredLessonCount
    missingRateCount += row.missingRateCount
    unconfirmedCoverageCount += row.unconfirmedCoverageCount
    conflictingCount += row.conflictingCount
    duplicateClaimCount += row.duplicateClaimCount
    if (row.confirmedPayCents !== null) {
      confirmedPaySum += row.confirmedPayCents
      anyKnownPay = true
    }
  }

  const exceptionCount = missingRateCount + unconfirmedCoverageCount + conflictingCount + duplicateClaimCount
  const incompleteData: string[] = []
  if (missingRateCount > 0) incompleteData.push(`${missingRateCount} lesson${missingRateCount === 1 ? '' : 's'} missing verified pay rate`)
  if (unconfirmedCoverageCount > 0) incompleteData.push(`${unconfirmedCoverageCount} covered lesson${unconfirmedCoverageCount === 1 ? '' : 's'} awaiting cover approval`)
  if (conflictingCount > 0) incompleteData.push(`${conflictingCount} conflicting teaching record${conflictingCount === 1 ? '' : 's'}`)
  if (duplicateClaimCount > 0) incompleteData.push(`${duplicateClaimCount} duplicate teaching claim${duplicateClaimCount === 1 ? '' : 's'}`)

  return {
    tenantId: options.tenantId,
    period,
    filters,
    summary: {
      confirmedMinutes,
      confirmedHours: Math.round((confirmedMinutes / 60) * 100) / 100,
      confirmedLessonCount,
      confirmedPayCents: !options.includeCompensation ? null : (anyKnownPay ? confirmedPaySum : (confirmedLessonCount === 0 ? 0 : null)),
      compensationVisible: options.includeCompensation,
      exceptionCount,
      missingRateCount,
      unconfirmedCoverageCount,
      conflictingCount,
      duplicateClaimCount,
      coveredLessonCount,
    },
    rows: filteredRows,
    availableTeachers: [...availableTeachers].sort((a, b) => a.localeCompare(b)),
    incompleteData,
  }
}

export function evaluatePayrollKpiValue(
  result: PayrollReportResult,
  card: CustomKpiCardConfig,
): number | null {
  switch (card.metricId) {
    case 'confirmedHours':
      return result.summary.confirmedHours
    case 'confirmedPay':
      return result.summary.confirmedPayCents
    case 'exceptions':
      return result.summary.exceptionCount
    case 'coveredLessons':
      return result.summary.coveredLessonCount
    case 'missingRates':
      return result.summary.missingRateCount
    default:
      return null
  }
}

function centsToUsdPlain(cents: number | null): string {
  if (cents === null || !Number.isSafeInteger(cents)) return 'Unavailable'
  return (cents / 100).toFixed(2)
}

export function exportPayrollReportCsv(result: PayrollReportResult, mode: 'summary' | 'detail'): string {
  const filterMeta: Record<string, string> = {
    teacher: result.filters.teacher,
    onlyExceptions: result.filters.onlyExceptions ? 'true' : '',
    onlyCovers: result.filters.onlyCovers ? 'true' : '',
    search: result.filters.search,
  }
  const showPay = result.summary.compensationVisible

  if (mode === 'summary') {
    const headers = showPay
      ? ['Teacher', 'Confirmed Hours', 'Lessons', 'Confirmed Pay (USD)', 'Covered', 'Exceptions']
      : ['Teacher', 'Confirmed Hours', 'Lessons', 'Covered', 'Exceptions']
    const rows = result.rows.map(row => showPay
      ? [row.teacherName, String(row.confirmedHours), String(row.confirmedLessonCount), centsToUsdPlain(row.confirmedPayCents), String(row.coveredLessonCount), String(row.exceptionCount)]
      : [row.teacherName, String(row.confirmedHours), String(row.confirmedLessonCount), String(row.coveredLessonCount), String(row.exceptionCount)],
    )
    return buildReportCsv(
      {
        report: 'Payroll teaching hours',
        mode: 'summary',
        period: result.period,
        filters: filterMeta,
        units: showPay ? 'Hours / USD' : 'Hours (compensation hidden)',
        incompleteData: result.incompleteData,
        totalMatchingRows: result.rows.length,
      },
      headers,
      rows,
    )
  }

  const headers = showPay
    ? ['Occurrence ID', 'Date', 'Actual Teacher', 'Assigned Teacher', 'Program', 'Minutes', 'Cover', 'Exception', 'Confirmed Pay (USD)']
    : ['Occurrence ID', 'Date', 'Actual Teacher', 'Assigned Teacher', 'Program', 'Minutes', 'Cover', 'Exception']
  const rows: (string | number | null)[][] = []
  for (const teacher of result.rows) {
    for (const occ of teacher.occurrences) {
      rows.push(showPay
        ? [occ.occurrenceId, occ.lessonDate, teacher.teacherName, occ.assignedTeacherName ?? '', occ.programName, String(occ.durationMinutes), occ.isCover ? 'Yes' : 'No', occ.exceptionLabel ?? '', centsToUsdPlain(occ.confirmedPayCents)]
        : [occ.occurrenceId, occ.lessonDate, teacher.teacherName, occ.assignedTeacherName ?? '', occ.programName, String(occ.durationMinutes), occ.isCover ? 'Yes' : 'No', occ.exceptionLabel ?? ''],
      )
    }
  }
  return buildReportCsv(
    {
      report: 'Payroll teaching hours',
      mode: 'detail',
      period: result.period,
      filters: filterMeta,
      units: showPay ? 'Minutes / USD' : 'Minutes (compensation hidden)',
      incompleteData: result.incompleteData,
      totalMatchingRows: rows.length,
    },
    headers,
    rows,
  )
}

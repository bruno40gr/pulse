import {
  buildReportCsv,
  isIsoDay,
  resolveReportPeriod,
  toSchoolLocalDay,
  type ReportPeriodSpec,
  type ResolvedReportPeriod,
} from './reporting-contract'
import type { CustomKpiCardConfig, ReportKpiMetricDefinition, ReportKpiPreset } from './reporting-kpi-cards'
import type { PaymentsAccountHolder } from './reporting-payments'

export type AttendanceCategory = 'attended' | 'missed' | 'canceled' | 'unmarked'

export type MakeupCreditState = 'owed' | 'booked' | 'used' | 'expired' | 'forfeited' | 'none' | 'unknown'

export type MakeupSourceOccurrence = {
  tenantId: string
  occurrenceId: string
  enrollmentId: string | null
  accountId: string | null
  accountName: string
  holders: PaymentsAccountHolder[]
  studentId: string
  studentPersonId?: string | null
  studentName: string
  instrument?: string | null
  programName: string
  instructorName?: string | null
  lessonDate: string
  occurrenceStatus: 'confirmed' | 'cancelled'
  /** Authoritative attendance status when recorded (`Present`, `No-show`, `Excused absence`). */
  attendanceStatus?: 'Present' | 'No-show' | 'Excused absence' | null
  /** Optional linked makeup credit earned from this occurrence. */
  credit?: {
    id: string
    status: 'available' | 'booked' | 'used' | 'expired' | 'forfeited' | string
    reason?: string | null
    policySource?: 'policy' | 'default' | string | null
    noticeHours?: number | null
    earnedAt?: string | null
    expiresAt?: string | null
    bookedOccurrenceId?: string | null
    bookedLessonDate?: string | null
    reinstated?: boolean
    reinstatedAt?: string | null
  } | null
}

export type MakeupsFilters = {
  attendance?: AttendanceCategory | ''
  makeupStatus?: MakeupCreditState | ''
  instrument?: string
  instructor?: string
  search?: string
}

export type MakeupsSortKey = 'lessonDate' | 'holderName' | 'instructor' | 'expiresAt'

export type MakeupsReportRow = {
  occurrenceId: string
  accountId: string | null
  holderName: string
  holderPersonId: string | null
  coHolders: { id: string; name: string }[]
  studentId: string
  studentName: string
  programName: string
  instrument: string | null
  instructorName: string | null
  lessonDate: string
  attendance: AttendanceCategory
  attendanceLabel: string
  attendanceTone: 'success' | 'neutral' | 'warning' | 'error' | 'info'
  makeupStatus: MakeupCreditState
  makeupStatusLabel: string
  makeupStatusTone: 'success' | 'neutral' | 'warning' | 'error' | 'info'
  creditId: string | null
  policyOutcome: string | null
  policySource: string | null
  noticeHours: number | null
  earnedDate: string | null
  expiresDate: string | null
  bookedOccurrenceId: string | null
  bookedLessonDate: string | null
  reinstated: boolean
  reinstatedDate: string | null
}

export type MakeupsReportSummary = {
  totalLessons: number
  attendedCount: number
  missedCount: number
  canceledCount: number
  unmarkedCount: number
  /** Null when attended + missed is 0. */
  attendanceRatePercent: number | null
  owedCount: number
  bookedCount: number
  usedCount: number
  expiredCount: number
  forfeitedCount: number
  unknownCreditCount: number
}

export type MakeupsReportResult = {
  tenantId: string
  period: ResolvedReportPeriod
  filters: Required<MakeupsFilters>
  summary: MakeupsReportSummary
  rows: MakeupsReportRow[]
  availableInstruments: string[]
  availableInstructors: string[]
  incompleteData: string[]
}

export const MAKEUPS_KPI_CATALOG: readonly ReportKpiMetricDefinition[] = [
  { id: 'makeupsOwed', defaultLabel: 'Makeups owed', format: 'count', emphasis: 'error', allowedFilterKeys: ['instrument', 'instructor'] },
  { id: 'bookedMakeups', defaultLabel: 'Booked makeups', format: 'count', allowedFilterKeys: ['instrument', 'instructor'] },
  { id: 'missedLessons', defaultLabel: 'Missed lessons', format: 'count', allowedFilterKeys: ['instrument', 'instructor'] },
  { id: 'usedMakeups', defaultLabel: 'Used makeups', format: 'count', emphasis: 'success', allowedFilterKeys: ['instrument', 'instructor'] },
  { id: 'expiredMakeups', defaultLabel: 'Expired makeups', format: 'count', allowedFilterKeys: ['instrument', 'instructor'] },
  { id: 'unmarkedLessons', defaultLabel: 'Unmarked lessons', format: 'count', allowedFilterKeys: ['instrument', 'instructor'] },
  { id: 'canceledLessons', defaultLabel: 'Canceled lessons', format: 'count', allowedFilterKeys: ['instrument', 'instructor'] },
  { id: 'attendanceRate', defaultLabel: 'Attendance rate', format: 'percent', allowedFilterKeys: ['instrument', 'instructor'] },
]

export const MAKEUPS_DEFAULT_KPI_CARDS: CustomKpiCardConfig[] = [
  { id: 'makeups-slot-1', metricId: 'makeupsOwed', label: 'Makeups owed' },
  { id: 'makeups-slot-2', metricId: 'bookedMakeups', label: 'Booked makeups' },
  { id: 'makeups-slot-3', metricId: 'missedLessons', label: 'Missed lessons' },
]

export const MAKEUPS_KPI_PRESETS: readonly ReportKpiPreset[] = [
  { id: 'makeups-slot-1', metricId: 'makeupsOwed', label: 'Makeups owed', description: 'Unbooked makeup lessons still owed' },
  { id: 'makeups-slot-2', metricId: 'bookedMakeups', label: 'Booked makeups', description: 'Makeup lessons currently scheduled' },
  { id: 'makeups-slot-3', metricId: 'missedLessons', label: 'Missed lessons', description: 'Excused and unexcused absences in period' },
  { id: 'makeups-preset-used', metricId: 'usedMakeups', label: 'Used makeups', description: 'Makeup lessons completed in this period' },
  { id: 'makeups-preset-expired', metricId: 'expiredMakeups', label: 'Expired makeups', description: 'Makeup credits expired under policy' },
  { id: 'makeups-preset-unmarked', metricId: 'unmarkedLessons', label: 'Unmarked lessons', description: 'Past lessons still missing attendance' },
]

function resolveHierarchy(occ: MakeupSourceOccurrence): {
  holderName: string
  holderPersonId: string | null
  coHolders: { id: string; name: string }[]
} {
  const valid = occ.holders.filter(h => h.name && h.name.trim())
  const primary = valid.find(h => h.isPrimary) ?? valid[0] ?? null
  const holderName = primary ? primary.name.trim() : (occ.accountName.trim() || occ.studentName.trim() || 'Account holder')
  const holderPersonId = primary ? primary.id : null
  const coHolders = valid
    .filter(h => !primary || h.id !== primary.id)
    .map(h => ({ id: h.id, name: h.name.trim() }))
  return { holderName, holderPersonId, coHolders }
}

function classifyAttendance(occ: MakeupSourceOccurrence): {
  category: AttendanceCategory
  label: string
  tone: 'success' | 'neutral' | 'warning' | 'error' | 'info'
} {
  if (occ.occurrenceStatus === 'cancelled') {
    return { category: 'canceled', label: 'Canceled', tone: 'neutral' }
  }
  if (occ.attendanceStatus === 'Present') {
    return { category: 'attended', label: 'Attended', tone: 'success' }
  }
  if (occ.attendanceStatus === 'No-show') {
    return { category: 'missed', label: 'No-show', tone: 'error' }
  }
  if (occ.attendanceStatus === 'Excused absence') {
    return { category: 'missed', label: 'Excused absence', tone: 'warning' }
  }
  return { category: 'unmarked', label: 'Unmarked', tone: 'neutral' }
}

/**
 * Maps recorded credit state into a single mutually exclusive bucket without recalculating
 * historical policy decisions or double-counting booked credits as unbooked.
 */
function classifyCreditState(
  credit: MakeupSourceOccurrence['credit'],
  today: string,
  timeZone: string,
): {
  state: MakeupCreditState
  label: string
  tone: 'success' | 'neutral' | 'warning' | 'error' | 'info'
  expiresDate: string | null
  bookedDate: string | null
} {
  if (!credit) {
    return { state: 'none', label: 'No makeup', tone: 'neutral', expiresDate: null, bookedDate: null }
  }
  const expiresDate = toSchoolLocalDay(credit.expiresAt, timeZone)
  const bookedDate = toSchoolLocalDay(credit.bookedLessonDate, timeZone)
  const raw = (credit.status || '').trim().toLowerCase()

  if (raw === 'used') {
    return { state: 'used', label: 'Used', tone: 'success', expiresDate, bookedDate }
  }
  if (raw === 'booked' || (raw === 'available' && Boolean(credit.bookedOccurrenceId))) {
    // Booking removes the credit from the unbooked/owed total.
    return { state: 'booked', label: 'Booked', tone: 'info', expiresDate, bookedDate }
  }
  if (raw === 'expired') {
    return { state: 'expired', label: 'Expired', tone: 'neutral', expiresDate, bookedDate }
  }
  if (raw === 'forfeited') {
    return { state: 'forfeited', label: 'Forfeited', tone: 'neutral', expiresDate, bookedDate }
  }
  if (raw === 'available') {
    // Preserve explicit recorded expiration only when the credit itself carries a past expiry date.
    if (expiresDate && expiresDate < today) {
      return { state: 'expired', label: 'Expired', tone: 'neutral', expiresDate, bookedDate }
    }
    return { state: 'owed', label: 'Still owed', tone: 'warning', expiresDate, bookedDate }
  }
  return { state: 'unknown', label: 'Unknown', tone: 'warning', expiresDate, bookedDate }
}

export function buildMakeupsReport(
  occurrences: readonly MakeupSourceOccurrence[],
  options: {
    tenantId: string
    period?: ReportPeriodSpec
    filters?: MakeupsFilters
    sort?: { key: MakeupsSortKey; direction: 'asc' | 'desc' }
    now?: Date
    today?: string
    timeZone?: string | null
  },
): MakeupsReportResult {
  const period = resolveReportPeriod(options.period ?? { preset: 'last-30-days' }, {
    now: options.now,
    today: options.today,
    timeZone: options.timeZone,
  })
  const filters: Required<MakeupsFilters> = {
    attendance: options.filters?.attendance ?? '',
    makeupStatus: options.filters?.makeupStatus ?? '',
    instrument: (options.filters?.instrument ?? '').trim(),
    instructor: (options.filters?.instructor ?? '').trim(),
    search: (options.filters?.search ?? '').trim(),
  }

  const seenOccurrenceKeys = new Set<string>()
  const seenCreditIds = new Set<string>()
  const availableInstruments = new Set<string>()
  const availableInstructors = new Set<string>()
  const allRows: MakeupsReportRow[] = []

  for (const occ of occurrences) {
    if (occ.tenantId !== options.tenantId) continue
    const lessonDay = toSchoolLocalDay(occ.lessonDate, period.timeZone)
    if (!lessonDay || !isIsoDay(lessonDay)) continue

    // Keep records whose original lesson falls in the period, OR whose owed/booked credit is currently open.
    const inPeriod = lessonDay >= period.from && lessonDay <= period.to
    const creditState = classifyCreditState(occ.credit, period.today, period.timeZone)
    const isActiveCredit = creditState.state === 'owed' || creditState.state === 'booked'
    if (!inPeriod && !isActiveCredit) continue

    const dedupeKey = `${occ.occurrenceId}:${occ.studentId}`
    if (seenOccurrenceKeys.has(dedupeKey)) continue
    seenOccurrenceKeys.add(dedupeKey)

    // Prevent double counting a single credit ID across duplicate joins.
    const credit = occ.credit && !seenCreditIds.has(occ.credit.id) ? occ.credit : null
    if (credit) seenCreditIds.add(credit.id)

    const instrument = occ.instrument?.trim() || null
    const instructorName = occ.instructorName?.trim() || null
    if (instrument) availableInstruments.add(instrument)
    if (instructorName) availableInstructors.add(instructorName)

    const hierarchy = resolveHierarchy(occ)
    const att = classifyAttendance(occ)
    const finalCredit = credit ? creditState : classifyCreditState(null, period.today, period.timeZone)

    const rawProgram = occ.programName.trim()
    const cleanProgramName = !rawProgram || /^(private|group|lesson|private lesson|group class)$/i.test(rawProgram)
      ? (instrument || 'Lesson')
      : /^monthly\s*[-–—]\s*/i.test(rawProgram) && instrument
        ? instrument
        : rawProgram

    allRows.push({
      occurrenceId: occ.occurrenceId,
      accountId: occ.accountId,
      holderName: hierarchy.holderName,
      holderPersonId: hierarchy.holderPersonId,
      coHolders: hierarchy.coHolders,
      studentId: occ.studentId,
      studentName: occ.studentName.trim() || 'Student',
      programName: cleanProgramName,
      instrument,
      instructorName,
      lessonDate: lessonDay,
      attendance: att.category,
      attendanceLabel: att.label,
      attendanceTone: att.tone,
      makeupStatus: finalCredit.state,
      makeupStatusLabel: finalCredit.label,
      makeupStatusTone: finalCredit.tone,
      creditId: credit?.id ?? null,
      policyOutcome: credit?.reason?.trim() || null,
      policySource: credit?.policySource === 'policy'
        ? 'School policy'
        : credit?.policySource === 'default'
          ? 'Default policy'
          : null,
      noticeHours: typeof credit?.noticeHours === 'number' && Number.isFinite(credit.noticeHours)
        ? credit.noticeHours
        : null,
      earnedDate: toSchoolLocalDay(credit?.earnedAt, period.timeZone),
      expiresDate: finalCredit.expiresDate,
      bookedOccurrenceId: credit?.bookedOccurrenceId ?? null,
      bookedLessonDate: finalCredit.bookedDate,
      reinstated: Boolean(credit?.reinstated),
      reinstatedDate: toSchoolLocalDay(credit?.reinstatedAt, period.timeZone),
    })
  }

  const filteredRows = allRows.filter(row => {
    if (filters.attendance && row.attendance !== filters.attendance) return false
    if (filters.makeupStatus && row.makeupStatus !== filters.makeupStatus) return false
    if (filters.instrument && (row.instrument ?? '').toLowerCase() !== filters.instrument.toLowerCase()) return false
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
        row.attendanceLabel,
        row.makeupStatusLabel,
        row.policyOutcome ?? '',
      ].join(' ').toLowerCase()
      if (!haystack.includes(q)) return false
    }
    return true
  })

  const sortSpec = options.sort ?? { key: 'lessonDate', direction: 'desc' }
  filteredRows.sort((a, b) => {
    const dir = sortSpec.direction === 'asc' ? 1 : -1
    if (sortSpec.key === 'holderName') {
      const cmp = a.holderName.localeCompare(b.holderName)
      if (cmp !== 0) return cmp * dir
    } else if (sortSpec.key === 'instructor') {
      const cmp = (a.instructorName ?? '').localeCompare(b.instructorName ?? '')
      if (cmp !== 0) return cmp * dir
    } else if (sortSpec.key === 'expiresAt') {
      const aExp = a.expiresDate ?? '9999-99-99'
      const bExp = b.expiresDate ?? '9999-99-99'
      const cmp = aExp.localeCompare(bExp)
      if (cmp !== 0) return cmp * dir
    } else {
      const cmp = a.lessonDate.localeCompare(b.lessonDate)
      if (cmp !== 0) return cmp * dir
    }
    return b.lessonDate.localeCompare(a.lessonDate) || a.studentName.localeCompare(b.studentName)
  })

  let attendedCount = 0
  let missedCount = 0
  let canceledCount = 0
  let unmarkedCount = 0
  let owedCount = 0
  let bookedCount = 0
  let usedCount = 0
  let expiredCount = 0
  let forfeitedCount = 0
  let unknownCreditCount = 0

  for (const row of filteredRows) {
    if (row.attendance === 'attended') attendedCount += 1
    else if (row.attendance === 'missed') missedCount += 1
    else if (row.attendance === 'canceled') canceledCount += 1
    else unmarkedCount += 1

    if (row.makeupStatus === 'owed') owedCount += 1
    else if (row.makeupStatus === 'booked') bookedCount += 1
    else if (row.makeupStatus === 'used') usedCount += 1
    else if (row.makeupStatus === 'expired') expiredCount += 1
    else if (row.makeupStatus === 'forfeited') forfeitedCount += 1
    else if (row.makeupStatus === 'unknown') unknownCreditCount += 1
  }

  const attendanceDenom = attendedCount + missedCount
  const attendanceRatePercent = attendanceDenom > 0
    ? Math.round((attendedCount / attendanceDenom) * 1000) / 10
    : null

  const incompleteData: string[] = []
  if (unmarkedCount > 0) {
    incompleteData.push(`${unmarkedCount} lesson${unmarkedCount === 1 ? '' : 's'} with unmarked attendance`)
  }
  if (unknownCreditCount > 0) {
    incompleteData.push(`${unknownCreditCount} makeup record${unknownCreditCount === 1 ? '' : 's'} with unknown credit status`)
  }

  return {
    tenantId: options.tenantId,
    period,
    filters,
    summary: {
      totalLessons: filteredRows.length,
      attendedCount,
      missedCount,
      canceledCount,
      unmarkedCount,
      attendanceRatePercent,
      owedCount,
      bookedCount,
      usedCount,
      expiredCount,
      forfeitedCount,
      unknownCreditCount,
    },
    rows: filteredRows,
    availableInstruments: [...availableInstruments].sort((a, b) => a.localeCompare(b)),
    availableInstructors: [...availableInstructors].sort((a, b) => a.localeCompare(b)),
    incompleteData,
  }
}

export function evaluateMakeupsKpiValue(
  rows: readonly MakeupsReportRow[],
  card: CustomKpiCardConfig,
): number | null {
  const scoped = rows.filter(row => {
    if (!card.filterKey || !card.filterValue) return true
    const target = card.filterValue.toLowerCase()
    if (card.filterKey === 'instrument') return (row.instrument ?? '').toLowerCase() === target
    if (card.filterKey === 'instructor') return (row.instructorName ?? '').toLowerCase() === target
    return true
  })

  switch (card.metricId) {
    case 'makeupsOwed':
      return scoped.filter(r => r.makeupStatus === 'owed').length
    case 'bookedMakeups':
      return scoped.filter(r => r.makeupStatus === 'booked').length
    case 'missedLessons':
      return scoped.filter(r => r.attendance === 'missed').length
    case 'usedMakeups':
      return scoped.filter(r => r.makeupStatus === 'used').length
    case 'expiredMakeups':
      return scoped.filter(r => r.makeupStatus === 'expired').length
    case 'unmarkedLessons':
      return scoped.filter(r => r.attendance === 'unmarked').length
    case 'canceledLessons':
      return scoped.filter(r => r.attendance === 'canceled').length
    case 'attendanceRate': {
      const attended = scoped.filter(r => r.attendance === 'attended').length
      const missed = scoped.filter(r => r.attendance === 'missed').length
      if (attended + missed === 0) return null
      return Math.round((attended / (attended + missed)) * 1000) / 10
    }
    default:
      return null
  }
}

export function exportMakeupsReportCsv(result: MakeupsReportResult, mode: 'summary' | 'detail'): string {
  const filterMeta: Record<string, string> = {
    attendance: result.filters.attendance,
    makeupStatus: result.filters.makeupStatus,
    instrument: result.filters.instrument,
    instructor: result.filters.instructor,
    search: result.filters.search,
  }
  const s = result.summary

  if (mode === 'summary') {
    const rows: (string | number | null)[][] = [
      ['Makeups still owed (unbooked)', String(s.owedCount)],
      ['Booked makeups', String(s.bookedCount)],
      ['Used makeups', String(s.usedCount)],
      ['Expired makeups', String(s.expiredCount)],
      ['Forfeited makeups', String(s.forfeitedCount)],
      ['Unknown credit status', String(s.unknownCreditCount)],
      ['Attended lessons', String(s.attendedCount)],
      ['Missed lessons', String(s.missedCount)],
      ['Canceled lessons', String(s.canceledCount)],
      ['Unmarked lessons', String(s.unmarkedCount)],
      ['Attendance rate', s.attendanceRatePercent !== null ? `${s.attendanceRatePercent}%` : 'Unavailable'],
    ]
    return buildReportCsv(
      {
        report: 'Missed lessons & makeups',
        mode: 'summary',
        period: result.period,
        filters: filterMeta,
        units: 'Lessons / makeup credits (lessons only)',
        incompleteData: result.incompleteData,
        totalMatchingRows: result.rows.length,
      },
      ['Metric', 'Value'],
      rows,
    )
  }

  const rows: (string | number | null)[][] = result.rows.map(row => [
    row.occurrenceId,
    row.holderName,
    row.studentName,
    row.lessonDate,
    row.instructorName ?? '',
    row.instrument ?? '',
    row.attendanceLabel,
    row.makeupStatusLabel,
    row.creditId ?? '',
    row.policySource ?? '',
    row.policyOutcome ?? '',
    row.noticeHours !== null ? `${row.noticeHours}h` : '',
    row.bookedLessonDate ?? '',
    row.expiresDate ?? '',
    row.reinstated ? (row.reinstatedDate || 'Yes') : '',
  ])

  return buildReportCsv(
    {
      report: 'Missed lessons & makeups',
      mode: 'detail',
      period: result.period,
      filters: filterMeta,
      units: 'Lessons / makeup credits (lessons only)',
      incompleteData: result.incompleteData,
      totalMatchingRows: result.rows.length,
    },
    [
      'Occurrence ID',
      'Account Holder',
      'Student',
      'Lesson Date',
      'Instructor',
      'Instrument',
      'Attendance',
      'Makeup Status',
      'Credit ID',
      'Policy Source',
      'Policy Outcome',
      'Notice',
      'Booked Makeup Date',
      'Credit Expiry',
      'Reinstated',
    ],
    rows,
  )
}

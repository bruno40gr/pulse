import { COMMUNICATION_TIME_ZONE } from './communication-time'

export type ReportPeriodPreset =
  | 'last-30-days'
  | 'last-3-months'
  | 'last-6-months'
  | 'last-12-months'
  | 'this-month'
  | 'last-month'
  | 'this-quarter'
  | 'year-to-date'
  | 'custom'

export type ReportPeriodSpec =
  | { preset: Exclude<ReportPeriodPreset, 'custom'> }
  | { preset: 'custom'; from: string; to: string }

export type ResolvedReportPeriod = {
  preset: ReportPeriodPreset
  kind: 'rolling' | 'calendar' | 'fixed'
  label: string
  from: string
  to: string
  today: string
  timeZone: string
}

export type SavedReportView<Filters = Record<string, string>> = {
  id: string
  name: string
  reportId: string
  period: ReportPeriodSpec
  filters: Filters
  sort?: { key: string; direction: 'asc' | 'desc' }
  groupBy?: string
  columns?: string[]
  updatedAt: string
}

export type PaginatedReportSlice<Row> = {
  rows: Row[]
  page: number
  pageSize: number
  totalRows: number
  totalPages: number
}

export const REPORT_PERIOD_OPTIONS: readonly { value: ReportPeriodPreset; label: string; kind: 'rolling' | 'calendar' | 'fixed' }[] = [
  { value: 'last-30-days', label: 'Last 30 days', kind: 'rolling' },
  { value: 'this-month', label: 'This month', kind: 'calendar' },
  { value: 'last-month', label: 'Last month', kind: 'calendar' },
  { value: 'last-3-months', label: 'Last 3 months', kind: 'rolling' },
  { value: 'last-6-months', label: 'Last 6 months', kind: 'rolling' },
  { value: 'last-12-months', label: 'Last 12 months', kind: 'rolling' },
  { value: 'this-quarter', label: 'This quarter', kind: 'calendar' },
  { value: 'year-to-date', label: 'Year to date', kind: 'calendar' },
  { value: 'custom', label: 'Custom dates', kind: 'fixed' },
]

export const REPORT_PAGE_SIZES = [25, 50, 100, 250] as const

const ISO_DAY = /^20\d{2}-\d{2}-\d{2}$/

export function isIsoDay(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DAY.test(value)) return false
  const parsed = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(parsed) && new Date(parsed).toISOString().startsWith(value)
}

export function validTimeZone(timeZone: string | null | undefined): string {
  if (!timeZone || typeof timeZone !== 'string') return COMMUNICATION_TIME_ZONE
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date(0))
    return timeZone
  } catch {
    return COMMUNICATION_TIME_ZONE
  }
}

export function schoolLocalToday(now: Date = new Date(), timeZone?: string | null): string {
  const tz = validTimeZone(timeZone)
  return new Intl.DateTimeFormat('sv-SE', { timeZone: tz }).format(now)
}

export function toSchoolLocalDay(value: string | null | undefined, timeZone?: string | null): string | null {
  if (!value || typeof value !== 'string') return null
  const trimmed = value.trim()
  if (isIsoDay(trimmed)) return trimmed
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) return null
  return schoolLocalToday(parsed, timeZone)
}

export function daysBetweenIsoDays(earlier: string, later: string): number | null {
  if (!isIsoDay(earlier) || !isIsoDay(later)) return null
  const start = Date.parse(`${earlier}T00:00:00Z`)
  const end = Date.parse(`${later}T00:00:00Z`)
  return Math.round((end - start) / 86400000)
}

function addDays(isoDay: string, deltaDays: number): string {
  const ms = Date.parse(`${isoDay}T00:00:00Z`) + deltaDays * 86400000
  return new Date(ms).toISOString().slice(0, 10)
}

function subtractMonths(isoDay: string, months: number): string {
  const [y, m, d] = isoDay.split('-').map(Number)
  const totalMonths = y * 12 + (m - 1) - months
  const targetYear = Math.floor(totalMonths / 12)
  const targetMonth = ((totalMonths % 12) + 12) % 12
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  const clampedDay = Math.min(d, lastDayOfTargetMonth)
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
}

function lastDayOfMonth(year: number, monthIndexZeroBased: number): string {
  return new Date(Date.UTC(year, monthIndexZeroBased + 1, 0)).toISOString().slice(0, 10)
}

function firstDayOfMonth(year: number, monthIndexZeroBased: number): string {
  return `${String(year).padStart(4, '0')}-${String(monthIndexZeroBased + 1).padStart(2, '0')}-01`
}

/**
 * Resolves rolling, calendar, and fixed custom date ranges in the school's IANA timezone.
 * Fixed dates stay fixed; rolling windows advance with the school's local date.
 */
export function resolveReportPeriod(
  spec: ReportPeriodSpec,
  options?: { now?: Date; today?: string; timeZone?: string | null },
): ResolvedReportPeriod {
  const timeZone = validTimeZone(options?.timeZone)
  const today = options?.today && isIsoDay(options.today)
    ? options.today
    : schoolLocalToday(options?.now ?? new Date(), timeZone)
  const [year, month] = today.split('-').map(Number)
  const monthIdx = month - 1

  if (spec.preset === 'custom') {
    const validRange = isIsoDay(spec.from) && isIsoDay(spec.to) && spec.from <= spec.to
    const from = validRange ? spec.from : addDays(today, -29)
    const to = validRange ? spec.to : today
    return { preset: 'custom', kind: 'fixed', label: `${from} to ${to}`, from, to, today, timeZone }
  }

  switch (spec.preset) {
    case 'last-30-days':
      return { preset: spec.preset, kind: 'rolling', label: 'Last 30 days', from: addDays(today, -29), to: today, today, timeZone }
    case 'last-3-months':
      return { preset: spec.preset, kind: 'rolling', label: 'Last 3 months', from: subtractMonths(today, 3), to: today, today, timeZone }
    case 'last-6-months':
      return { preset: spec.preset, kind: 'rolling', label: 'Last 6 months', from: subtractMonths(today, 6), to: today, today, timeZone }
    case 'last-12-months':
      return { preset: spec.preset, kind: 'rolling', label: 'Last 12 months', from: subtractMonths(today, 12), to: today, today, timeZone }
    case 'this-month':
      return { preset: spec.preset, kind: 'calendar', label: 'This month', from: firstDayOfMonth(year, monthIdx), to: lastDayOfMonth(year, monthIdx), today, timeZone }
    case 'last-month': {
      const prevYear = monthIdx === 0 ? year - 1 : year
      const prevMonth = monthIdx === 0 ? 11 : monthIdx - 1
      return { preset: spec.preset, kind: 'calendar', label: 'Last month', from: firstDayOfMonth(prevYear, prevMonth), to: lastDayOfMonth(prevYear, prevMonth), today, timeZone }
    }
    case 'this-quarter': {
      const qStart = Math.floor(monthIdx / 3) * 3
      return { preset: spec.preset, kind: 'calendar', label: 'This quarter', from: firstDayOfMonth(year, qStart), to: lastDayOfMonth(year, qStart + 2), today, timeZone }
    }
    case 'year-to-date':
      return { preset: spec.preset, kind: 'calendar', label: 'Year to date', from: `${year}-01-01`, to: today, today, timeZone }
  }
}

export type ReportComparisonMode = 'previous-period' | 'prior-year' | 'custom' | 'none'

export type ReportComparisonSpec =
  | { mode: 'previous-period' | 'prior-year' | 'none' }
  | { mode: 'custom'; from: string; to: string }

export type ResolvedComparisonPeriod = {
  mode: ReportComparisonMode
  label: string
  from: string
  to: string
}

export const REPORT_COMPARISON_OPTIONS: readonly { value: ReportComparisonMode; label: string }[] = [
  { value: 'previous-period', label: 'Previous period' },
  { value: 'prior-year', label: 'Prior year' },
  { value: 'custom', label: 'Custom comparison' },
  { value: 'none', label: 'No comparison' },
]

export function resolveComparisonPeriod(
  primary: ResolvedReportPeriod,
  spec: ReportComparisonSpec = { mode: 'previous-period' },
): ResolvedComparisonPeriod | null {
  if (spec.mode === 'none') return null
  if (spec.mode === 'custom') {
    if (!isIsoDay(spec.from) || !isIsoDay(spec.to) || spec.from > spec.to) return null
    return {
      mode: 'custom',
      label: `${spec.from} to ${spec.to}`,
      from: spec.from,
      to: spec.to,
    }
  }
  if (spec.mode === 'prior-year') {
    return {
      mode: 'prior-year',
      label: 'Prior year',
      from: subtractMonths(primary.from, 12),
      to: subtractMonths(primary.to, 12),
    }
  }
  // Previous period: preserve full calendar month/quarter boundaries for calendar presets,
  // or match exact day count immediately preceding primary.from.
  if (primary.preset === 'this-month' || primary.preset === 'last-month') {
    const [y, m] = primary.from.split('-').map(Number)
    const prevYear = m === 1 ? y - 1 : y
    const prevMonthIdx = m === 1 ? 11 : m - 2
    return {
      mode: 'previous-period',
      label: 'Previous month',
      from: firstDayOfMonth(prevYear, prevMonthIdx),
      to: lastDayOfMonth(prevYear, prevMonthIdx),
    }
  }
  if (primary.preset === 'this-quarter') {
    const [y, m] = primary.from.split('-').map(Number)
    const qStartIdx = m - 1
    const prevQStart = qStartIdx === 0 ? 9 : qStartIdx - 3
    const prevYear = qStartIdx === 0 ? y - 1 : y
    return {
      mode: 'previous-period',
      label: 'Previous quarter',
      from: firstDayOfMonth(prevYear, prevQStart),
      to: lastDayOfMonth(prevYear, prevQStart + 2),
    }
  }
  const spanDays = (daysBetweenIsoDays(primary.from, primary.to) ?? 0) + 1
  const prevTo = addDays(primary.from, -1)
  const prevFrom = addDays(prevTo, -(spanDays - 1))
  return {
    mode: 'previous-period',
    label: 'Previous period',
    from: prevFrom,
    to: prevTo,
  }
}

export function parseReportPeriodParams(searchParams: URLSearchParams): ReportPeriodSpec | { error: string } {
  const raw = (searchParams.get('period') || 'last-30-days').trim() as ReportPeriodPreset
  const validPreset = REPORT_PERIOD_OPTIONS.some(option => option.value === raw)
  if (!validPreset) return { error: 'Choose a valid reporting period.' }
  if (raw !== 'custom') return { preset: raw }
  const from = (searchParams.get('from') || '').trim()
  const to = (searchParams.get('to') || '').trim()
  if (!isIsoDay(from) || !isIsoDay(to) || from > to) {
    return { error: 'Choose a valid custom date range.' }
  }
  return { preset: 'custom', from, to }
}

export function parseReportComparisonParams(searchParams: URLSearchParams): ReportComparisonSpec | { error: string } {
  const raw = (searchParams.get('compare') || 'previous-period').trim() as ReportComparisonMode
  const validMode = REPORT_COMPARISON_OPTIONS.some(option => option.value === raw)
  if (!validMode) return { error: 'Choose a valid comparison period.' }
  if (raw !== 'custom') return { mode: raw }
  const from = (searchParams.get('compareFrom') || '').trim()
  const to = (searchParams.get('compareTo') || '').trim()
  if (!isIsoDay(from) || !isIsoDay(to) || from > to) {
    return { error: 'Choose a valid custom comparison range.' }
  }
  return { mode: 'custom', from, to }
}

/**
 * Slices already-filtered rows for display without affecting full-set totals or exports.
 */
export function paginateReportRows<Row>(rows: readonly Row[], page: number, pageSize: number): PaginatedReportSlice<Row> {
  const safeSize = REPORT_PAGE_SIZES.includes(pageSize as typeof REPORT_PAGE_SIZES[number]) ? pageSize : 50
  const totalRows = rows.length
  const totalPages = Math.max(1, Math.ceil(totalRows / safeSize))
  const safePage = Number.isInteger(page) && page >= 1 ? Math.min(page, totalPages) : 1
  const start = (safePage - 1) * safeSize
  return {
    rows: rows.slice(start, start + safeSize),
    page: safePage,
    pageSize: safeSize,
    totalRows,
    totalPages,
  }
}

export function savedReportViewsStorageKey(tenantId: string, membershipId: string, reportId: string): string {
  return `odeon:reporting-views:v1:${encodeURIComponent(tenantId)}:${encodeURIComponent(membershipId)}:${encodeURIComponent(reportId)}`
}

export function normalizeSavedReportViews<Filters extends Record<string, string>>(
  raw: unknown,
  reportId: string,
  allowedColumns?: readonly string[],
): SavedReportView<Filters>[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const result: SavedReportView<Filters>[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const candidate = item as Record<string, unknown>
    const id = typeof candidate.id === 'string' ? candidate.id.trim() : ''
    const name = typeof candidate.name === 'string' ? candidate.name.trim() : ''
    if (!id || !name || name.length > 80 || seen.has(id)) continue
    if (candidate.reportId !== reportId) continue
    const rawPeriod = candidate.period && typeof candidate.period === 'object'
      ? candidate.period as Record<string, unknown>
      : null
    const preset = typeof rawPeriod?.preset === 'string' ? rawPeriod.preset as ReportPeriodPreset : 'last-30-days'
    if (!REPORT_PERIOD_OPTIONS.some(option => option.value === preset)) continue
    let period: ReportPeriodSpec
    if (preset === 'custom') {
      if (!isIsoDay(rawPeriod?.from) || !isIsoDay(rawPeriod?.to) || rawPeriod.from > rawPeriod.to) continue
      period = { preset: 'custom', from: rawPeriod.from, to: rawPeriod.to }
    } else {
      period = { preset }
    }
    const rawFilters = candidate.filters && typeof candidate.filters === 'object'
      ? candidate.filters as Record<string, unknown>
      : {}
    const filters: Record<string, string> = {}
    for (const [key, value] of Object.entries(rawFilters)) {
      if (typeof value === 'string') filters[key] = value
    }
    const rawSort = candidate.sort && typeof candidate.sort === 'object' ? candidate.sort as Record<string, unknown> : null
    const sortDirection: 'asc' | 'desc' | null = rawSort?.direction === 'asc'
      ? 'asc'
      : rawSort?.direction === 'desc'
        ? 'desc'
        : null
    const sort = rawSort && typeof rawSort.key === 'string' && sortDirection
      ? { key: rawSort.key, direction: sortDirection }
      : undefined
    const columns = Array.isArray(candidate.columns)
      ? candidate.columns.filter((col): col is string => typeof col === 'string' && (!allowedColumns || allowedColumns.includes(col)))
      : undefined
    seen.add(id)
    result.push({
      id,
      name,
      reportId,
      period,
      filters: filters as Filters,
      ...(sort ? { sort } : {}),
      ...(typeof candidate.groupBy === 'string' && candidate.groupBy ? { groupBy: candidate.groupBy } : {}),
      ...(columns && columns.length > 0 ? { columns } : {}),
      updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : '',
    })
  }
  return result.slice(0, 50)
}

function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  const text = String(value)
  const isSignedNumber = typeof value === 'number' || /^-?\d+(\.\d+)?$/.test(text)
  const formulaSafe = !isSignedNumber && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  if (/[",\r\n]/.test(formulaSafe)) return `"${formulaSafe.replace(/"/g, '""')}"`
  return formulaSafe
}

export type ReportCsvMetadata = {
  report: string
  mode: 'summary' | 'detail'
  period: ResolvedReportPeriod
  filters: Record<string, string>
  units: string
  incompleteData: readonly string[]
  totalMatchingRows: number
}

/**
 * Produces a CSV preserving report metadata, period, timezone, units, filters,
 * incomplete-data warnings, and every matching row regardless of UI pagination.
 */
export function buildReportCsv(
  metadata: ReportCsvMetadata,
  headers: readonly string[],
  rows: readonly (readonly (string | number | null | undefined)[])[],
): string {
  const filterSummary = Object.entries(metadata.filters)
    .filter(([, value]) => value && value !== 'all')
    .map(([key, value]) => `${key}=${value}`)
    .join('; ') || 'None'

  const metaLines: string[][] = [
    ['Report', metadata.report],
    ['Export', metadata.mode === 'summary' ? 'Summary' : 'Detailed'],
    ['Period', `${metadata.period.from} to ${metadata.period.to} (${metadata.period.label}, ${metadata.period.kind})`],
    ['School timezone', metadata.period.timeZone],
    ['Filters', filterSummary],
    ['Units', metadata.units],
    ['Matching records', String(metadata.totalMatchingRows)],
    ['Incomplete data', metadata.incompleteData.length > 0 ? metadata.incompleteData.join('; ') : 'None'],
  ]

  const lines = [
    ...metaLines.map(pair => pair.map(sanitizeCsvCell).join(',')),
    '',
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map(row => row.map(sanitizeCsvCell).join(',')),
  ]
  return `${lines.join('\r\n')}\r\n`
}

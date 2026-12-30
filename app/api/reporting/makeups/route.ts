import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { accountDataReviewEnabled } from '@/lib/account-data-review'
import {
  paginateReportRows,
  parseReportPeriodParams,
} from '@/lib/reporting-contract'
import { normalizeCustomKpiCards } from '@/lib/reporting-kpi-cards'
import {
  buildMakeupsReport,
  evaluateMakeupsKpiValue,
  exportMakeupsReportCsv,
  MAKEUPS_DEFAULT_KPI_CARDS,
  MAKEUPS_KPI_CATALOG,
  type AttendanceCategory,
  type MakeupCreditState,
  type MakeupSourceOccurrence,
  type MakeupsSortKey,
} from '@/lib/reporting-makeups'

const reply = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: {
    'Cache-Control': 'private, no-store',
    Vary: 'Cookie, Authorization',
  },
})

const VALID_ATTENDANCE = new Set<AttendanceCategory>(['attended', 'missed', 'canceled', 'unmarked'])
const VALID_MAKEUP_STATUS = new Set<MakeupCreditState>(['owed', 'booked', 'used', 'expired', 'forfeited', 'none', 'unknown'])
const VALID_SORT_KEYS = new Set<MakeupsSortKey>(['lessonDate', 'holderName', 'instructor', 'expiresAt'])

function parsePositiveInt(raw: string | null, fallback: number): number {
  if (!raw || !/^[1-9]\d{0,4}$/.test(raw)) return fallback
  return Number(raw)
}

async function resolveSchoolTimeZone(tenantId: string): Promise<string | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from('academy_workspaces')
      .select('state')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (error || !data || typeof data.state !== 'object' || data.state === null) return null
    const setup = (data.state as Record<string, unknown>).setup
    if (!setup || typeof setup !== 'object') return null
    const profile = (setup as Record<string, unknown>).profile
    if (!profile || typeof profile !== 'object') return null
    const tz = (profile as Record<string, unknown>).timezone
    return typeof tz === 'string' && tz.trim() ? tz.trim() : null
  } catch {
    return null
  }
}

export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, {
    permission: PERMISSIONS.contactsRead,
    allowDemo: false,
  })
  if (!access.ok) return reply({ error: access.error }, access.status)

  const actor = access.context
  const owner = actor?.roleKey === 'owner'
  if (!actor || (!owner && !actor.permissions.has(PERMISSIONS.billingRead))) {
    return reply({ error: 'Reporting access required.' }, 403)
  }

  const url = new URL(request.url)
  const params = url.searchParams

  const periodSpec = parseReportPeriodParams(params)
  if ('error' in periodSpec) return reply({ error: periodSpec.error }, 400)

  const rawAttendance = (params.get('attendance') || '').trim()
  if (rawAttendance && !VALID_ATTENDANCE.has(rawAttendance as AttendanceCategory)) {
    return reply({ error: 'Choose a valid attendance status.' }, 400)
  }

  const rawMakeupStatus = (params.get('makeupStatus') || '').trim()
  if (rawMakeupStatus && !VALID_MAKEUP_STATUS.has(rawMakeupStatus as MakeupCreditState)) {
    return reply({ error: 'Choose a valid makeup status.' }, 400)
  }

  const rawSortBy = (params.get('sortBy') || '').trim()
  const rawSortDir = (params.get('sortDir') || '').trim().toLowerCase()
  const sortDir: 'asc' | 'desc' = rawSortDir === 'asc' ? 'asc' : 'desc'
  if (rawSortBy && !VALID_SORT_KEYS.has(rawSortBy as MakeupsSortKey)) {
    return reply({ error: 'Choose a valid sort column.' }, 400)
  }

  const format = (params.get('format') || 'json').trim().toLowerCase()
  if (format !== 'json' && format !== 'csv') return reply({ error: 'Unsupported format.' }, 400)

  const exportMode = (params.get('export') || 'detail').trim().toLowerCase()
  if (exportMode !== 'summary' && exportMode !== 'detail') return reply({ error: 'Unsupported export mode.' }, 400)

  if (accountDataReviewEnabled()) {
    return reply({ unavailable: true })
  }

  const { data, error } = await supabaseAdmin.rpc('read_reporting_makeups', {
    p_tenant: access.tenantId,
  })

  if (error?.code === 'PGRST202') {
    return reply({ unavailable: true })
  }
  if (error || !data || typeof data !== 'object') {
    return reply({ error: 'Makeups report is unavailable. Try again.' }, 503)
  }

  const payload = data as { occurrences?: unknown }
  const rawOccurrences = Array.isArray(payload.occurrences) ? payload.occurrences as MakeupSourceOccurrence[] : []
  const timeZone = await resolveSchoolTimeZone(access.tenantId)

  const report = buildMakeupsReport(rawOccurrences, {
    tenantId: access.tenantId,
    period: periodSpec,
    timeZone,
    sort: rawSortBy ? { key: rawSortBy as MakeupsSortKey, direction: sortDir } : undefined,
    filters: {
      attendance: rawAttendance as AttendanceCategory | '',
      makeupStatus: rawMakeupStatus as MakeupCreditState | '',
      instrument: (params.get('instrument') || '').trim(),
      instructor: (params.get('instructor') || '').trim(),
      search: (params.get('search') || '').trim(),
    },
  })

  if (format === 'csv') {
    const csv = exportMakeupsReportCsv(report, exportMode)
    const filename = `odeon-makeups-${exportMode}-${report.period.today}.csv`
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie, Authorization',
      },
    })
  }

  let rawKpis: unknown = null
  const kpiParam = params.get('kpis')
  if (kpiParam) {
    try { rawKpis = JSON.parse(kpiParam) } catch { rawKpis = null }
  }
  const activeKpis = normalizeCustomKpiCards(rawKpis, MAKEUPS_KPI_CATALOG, MAKEUPS_DEFAULT_KPI_CARDS)
  const kpiValues: Record<string, number | null> = {}
  for (const card of activeKpis) {
    kpiValues[card.id] = evaluateMakeupsKpiValue(report.rows, card)
  }

  const page = parsePositiveInt(params.get('page'), 1)
  const pageSize = parsePositiveInt(params.get('pageSize'), 50)
  const paged = paginateReportRows(report.rows, page, pageSize)

  return reply({
    unavailable: false,
    tenantId: report.tenantId,
    period: report.period,
    filters: report.filters,
    summary: report.summary,
    kpiValues,
    incompleteData: report.incompleteData,
    availableInstruments: report.availableInstruments,
    availableInstructors: report.availableInstructors,
    pagination: {
      page: paged.page,
      pageSize: paged.pageSize,
      totalRows: paged.totalRows,
      totalPages: paged.totalPages,
    },
    rows: paged.rows,
  })
}

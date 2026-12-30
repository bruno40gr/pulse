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
  buildTuitionReport,
  evaluateTuitionKpiValue,
  exportTuitionReportCsv,
  TUITION_DEFAULT_KPI_CARDS,
  TUITION_KPI_CATALOG,
  type SubscriptionMovement,
  type TuitionSortKey,
  type TuitionSourceSubscription,
} from '@/lib/reporting-tuition'

const reply = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: {
    'Cache-Control': 'private, no-store',
    Vary: 'Cookie, Authorization',
  },
})

const VALID_MOVEMENTS = new Set<SubscriptionMovement>([
  'active',
  'started',
  'paused',
  'returned',
  'ended',
  'price-changed',
  'scheduled-future',
  'incomplete',
])
const VALID_SORT_KEYS = new Set<TuitionSortKey>(['effectiveDate', 'monthlyTuition', 'holderName', 'program'])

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
    permission: PERMISSIONS.billingRead,
    allowDemo: false,
  })
  if (!access.ok) return reply({ error: access.error }, access.status)

  const actor = access.context
  const owner = actor?.roleKey === 'owner'
  if (!actor || (!owner && !actor.permissions.has(PERMISSIONS.contactsRead))) {
    return reply({ error: 'Billing access required.' }, 403)
  }

  const url = new URL(request.url)
  const params = url.searchParams

  const periodSpec = parseReportPeriodParams(params)
  if ('error' in periodSpec) return reply({ error: periodSpec.error }, 400)

  const rawMovement = (params.get('movement') || '').trim()
  if (rawMovement && !VALID_MOVEMENTS.has(rawMovement as SubscriptionMovement)) {
    return reply({ error: 'Choose a valid subscription status.' }, 400)
  }

  const rawSortBy = (params.get('sortBy') || '').trim()
  const rawSortDir = (params.get('sortDir') || '').trim().toLowerCase()
  const sortDir: 'asc' | 'desc' = rawSortDir === 'asc' ? 'asc' : 'desc'
  if (rawSortBy && !VALID_SORT_KEYS.has(rawSortBy as TuitionSortKey)) {
    return reply({ error: 'Choose a valid sort column.' }, 400)
  }

  const format = (params.get('format') || 'json').trim().toLowerCase()
  if (format !== 'json' && format !== 'csv') return reply({ error: 'Unsupported format.' }, 400)

  const exportMode = (params.get('export') || 'detail').trim().toLowerCase()
  if (exportMode !== 'summary' && exportMode !== 'detail') return reply({ error: 'Unsupported export mode.' }, 400)

  if (accountDataReviewEnabled()) {
    return reply({ unavailable: true })
  }

  const { data, error } = await supabaseAdmin.rpc('read_reporting_tuition', {
    p_tenant: access.tenantId,
  })

  if (error?.code === 'PGRST202') {
    return reply({ unavailable: true })
  }
  if (error || !data || typeof data !== 'object') {
    return reply({ error: 'Tuition report is unavailable. Try again.' }, 503)
  }

  const payload = data as { subscriptions?: unknown }
  const rawSubs = Array.isArray(payload.subscriptions) ? payload.subscriptions as TuitionSourceSubscription[] : []
  const timeZone = await resolveSchoolTimeZone(access.tenantId)

  const report = buildTuitionReport(rawSubs, {
    tenantId: access.tenantId,
    period: periodSpec,
    timeZone,
    sort: rawSortBy ? { key: rawSortBy as TuitionSortKey, direction: sortDir } : undefined,
    filters: {
      movement: rawMovement as SubscriptionMovement | '',
      instrument: (params.get('instrument') || '').trim(),
      program: (params.get('program') || '').trim(),
      instructor: (params.get('instructor') || '').trim(),
      search: (params.get('search') || '').trim(),
    },
  })

  if (format === 'csv') {
    const csv = exportTuitionReportCsv(report, exportMode)
    const filename = `odeon-tuition-${exportMode}-${report.period.today}.csv`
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

  // Evaluate admin-customized KPI cards over the FULL filtered result set before pagination.
  let rawKpis: unknown = null
  const kpiParam = params.get('kpis')
  if (kpiParam) {
    try { rawKpis = JSON.parse(kpiParam) } catch { rawKpis = null }
  }
  const activeKpis = normalizeCustomKpiCards(rawKpis, TUITION_KPI_CATALOG, TUITION_DEFAULT_KPI_CARDS)
  const kpiValues: Record<string, number | null> = {}
  for (const card of activeKpis) {
    kpiValues[card.id] = evaluateTuitionKpiValue(report.rows, card)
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
    availablePrograms: report.availablePrograms,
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

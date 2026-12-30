import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { accountDataReviewEnabled } from '@/lib/account-data-review'
import {
  isIsoDay,
  paginateReportRows,
  parseReportPeriodParams,
} from '@/lib/reporting-contract'
import { normalizeCustomKpiCards } from '@/lib/reporting-kpi-cards'
import {
  buildPaymentsReport,
  evaluatePaymentsKpiValue,
  exportPaymentsReportCsv,
  PAYMENTS_DEFAULT_KPI_CARDS,
  PAYMENTS_KPI_CATALOG,
  type AgingBucketKey,
  type PaymentsQuickFilter,
  type PaymentsSourceAccount,
} from '@/lib/reporting-payments'

const reply = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: {
    'Cache-Control': 'private, no-store',
    Vary: 'Cookie, Authorization',
  },
})

const VALID_SHOW = new Set<PaymentsQuickFilter>(['open', 'overdue', 'failed', 'resolved', 'all'])
const VALID_BUCKETS = new Set<AgingBucketKey>(['not-due', '1-30', '31-60', '61-90', '91+', 'unknown'])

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
  // Recheck school and role permissions on every run, detail view, and CSV export.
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

  const rawShow = (params.get('show') || 'open').trim() as PaymentsQuickFilter
  if (!VALID_SHOW.has(rawShow)) return reply({ error: 'Choose a valid payment view.' }, 400)

  const rawBucket = (params.get('bucket') || '').trim()
  if (rawBucket && !VALID_BUCKETS.has(rawBucket as AgingBucketKey)) {
    return reply({ error: 'Choose a valid overdue age range.' }, 400)
  }

  const rawSortBy = (params.get('sortBy') || '').trim()
  const sortBy = rawSortBy === 'oldestDue' || rawSortBy === 'overdue' || rawSortBy === 'outstanding' || rawSortBy === 'holderName'
    ? rawSortBy
    : null
  const rawSortDir = (params.get('sortDir') || '').trim().toLowerCase()
  const sortDir: 'asc' | 'desc' = rawSortDir === 'desc' ? 'desc' : 'asc'
  if (rawSortBy && !sortBy) {
    return reply({ error: 'Choose a valid sort column.' }, 400)
  }

  const format = (params.get('format') || 'json').trim().toLowerCase()
  if (format !== 'json' && format !== 'csv') return reply({ error: 'Unsupported format.' }, 400)

  const exportMode = (params.get('export') || 'detail').trim().toLowerCase()
  if (exportMode !== 'summary' && exportMode !== 'detail') return reply({ error: 'Unsupported export mode.' }, 400)

  if (accountDataReviewEnabled()) {
    return reply({ unavailable: true })
  }

  const sourceTenant = process.env.OPUS_BILLING_READ_TENANT
  const sourceDate = process.env.OPUS_BILLING_READ_AS_OF
  const useOpusSnapshot = sourceTenant === access.tenantId && isIsoDay(sourceDate)

  const { data, error } = await supabaseAdmin.rpc('read_reporting_payments', {
    p_tenant: access.tenantId,
    p_as_of: useOpusSnapshot ? sourceDate : null,
  })

  // Missing RPC reports unavailable explicitly; connectivity/permission errors stay 503.
  if (error?.code === 'PGRST202') {
    return reply({ unavailable: true })
  }
  if (error || !data || typeof data !== 'object') {
    return reply({ error: 'Payments report is unavailable. Try again.' }, 503)
  }

  const payload = data as { accounts?: unknown }
  const rawAccounts = Array.isArray(payload.accounts) ? payload.accounts as PaymentsSourceAccount[] : []
  const timeZone = await resolveSchoolTimeZone(access.tenantId)

  const report = buildPaymentsReport(rawAccounts, {
    tenantId: access.tenantId,
    period: periodSpec,
    today: useOpusSnapshot ? sourceDate : undefined,
    timeZone,
    sort: sortBy ? { key: sortBy, direction: sortDir } : undefined,
    filters: {
      show: rawShow,
      bucket: rawBucket as AgingBucketKey | '',
      method: (params.get('method') || '').trim(),
      payer: (params.get('payer') || '').trim(),
      outcome: (params.get('outcome') || '').trim(),
      search: (params.get('search') || '').trim(),
    },
  })

  if (format === 'csv') {
    const csv = exportPaymentsReportCsv(report, exportMode)
    const filename = `odeon-payments-${exportMode}-${report.period.today}.csv`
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
  const activeKpis = normalizeCustomKpiCards(rawKpis, PAYMENTS_KPI_CATALOG, PAYMENTS_DEFAULT_KPI_CARDS)
  const kpiValues: Record<string, number | null> = {}
  for (const card of activeKpis) {
    kpiValues[card.id] = evaluatePaymentsKpiValue(report.rows, card)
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
    pagination: {
      page: paged.page,
      pageSize: paged.pageSize,
      totalRows: paged.totalRows,
      totalPages: paged.totalPages,
    },
    rows: paged.rows,
  })
}

import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { accountDataReviewEnabled } from '@/lib/account-data-review'
import {
  isIsoDay,
  paginateReportRows,
  parseReportComparisonParams,
  parseReportPeriodParams,
} from '@/lib/reporting-contract'
import { normalizeCustomKpiCards } from '@/lib/reporting-kpi-cards'
import {
  buildIncomeReport,
  evaluateIncomeKpiValue,
  exportIncomeReportCsv,
  INCOME_DEFAULT_KPI_CARDS,
  INCOME_KPI_CATALOG,
  type DepositStatus,
  type IncomeCategory,
  type IncomeGroupSortKey,
  type IncomeSourceAccount,
  type IncomeTxSortKey,
  type IncomeViewMode,
} from '@/lib/reporting-income'

const reply = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: {
    'Cache-Control': 'private, no-store',
    Vary: 'Cookie, Authorization',
  },
})

const VALID_VIEWS = new Set<IncomeViewMode>(['transactions', 'service', 'instructor', 'method'])
const VALID_CATEGORIES = new Set<IncomeCategory>(['tuition', 'booking', 'service_order', 'retail', 'unallocated'])
const VALID_DEPOSIT_STATUSES = new Set<DepositStatus>([
  'funded',
  'recorded_cash',
  'recorded_check',
  'unconfirmed',
  'reversed',
  'unmatched',
])
const VALID_TX_SORT = new Set<IncomeTxSortKey>(['postedDate', 'fundedDate', 'amount', 'holderName'])
const VALID_GROUP_SORT = new Set<IncomeGroupSortKey>(['netCollected', 'grossReceipts', 'change', 'label'])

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

  const comparisonSpec = parseReportComparisonParams(params)
  if ('error' in comparisonSpec) return reply({ error: comparisonSpec.error }, 400)

  const rawView = (params.get('view') || 'transactions').trim() as IncomeViewMode
  if (!VALID_VIEWS.has(rawView)) return reply({ error: 'Choose a valid income view.' }, 400)

  const rawCategory = (params.get('category') || '').trim()
  if (rawCategory && !VALID_CATEGORIES.has(rawCategory as IncomeCategory)) {
    return reply({ error: 'Choose a valid category.' }, 400)
  }

  const rawDepositStatus = (params.get('depositStatus') || '').trim()
  if (rawDepositStatus && !VALID_DEPOSIT_STATUSES.has(rawDepositStatus as DepositStatus)) {
    return reply({ error: 'Choose a valid deposit status.' }, 400)
  }

  const rawSortBy = (params.get('sortBy') || '').trim()
  const rawSortDir = (params.get('sortDir') || '').trim().toLowerCase()
  const sortDir: 'asc' | 'desc' = rawSortDir === 'asc' ? 'asc' : 'desc'

  let txSort: { key: IncomeTxSortKey; direction: 'asc' | 'desc' } | undefined
  let groupSort: { key: IncomeGroupSortKey; direction: 'asc' | 'desc' } | undefined
  if (rawSortBy) {
    if (rawView === 'transactions') {
      if (!VALID_TX_SORT.has(rawSortBy as IncomeTxSortKey)) {
        return reply({ error: 'Choose a valid sort column.' }, 400)
      }
      txSort = { key: rawSortBy as IncomeTxSortKey, direction: sortDir }
    } else {
      if (!VALID_GROUP_SORT.has(rawSortBy as IncomeGroupSortKey)) {
        return reply({ error: 'Choose a valid sort column.' }, 400)
      }
      groupSort = { key: rawSortBy as IncomeGroupSortKey, direction: sortDir }
    }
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

  const { data, error } = await supabaseAdmin.rpc('read_reporting_income', {
    p_tenant: access.tenantId,
    p_as_of: useOpusSnapshot ? sourceDate : null,
  })

  if (error?.code === 'PGRST202') {
    return reply({ unavailable: true })
  }
  if (error || !data || typeof data !== 'object') {
    return reply({ error: 'Income report is unavailable. Try again.' }, 503)
  }

  const payload = data as { accounts?: unknown }
  const rawAccounts = Array.isArray(payload.accounts) ? payload.accounts as IncomeSourceAccount[] : []
  const timeZone = await resolveSchoolTimeZone(access.tenantId)

  const report = buildIncomeReport(rawAccounts, {
    tenantId: access.tenantId,
    period: periodSpec,
    comparison: comparisonSpec,
    today: useOpusSnapshot ? sourceDate : undefined,
    timeZone,
    txSort,
    groupSort,
    filters: {
      view: rawView,
      method: (params.get('method') || '').trim(),
      category: rawCategory as IncomeCategory | '',
      depositStatus: rawDepositStatus as DepositStatus | '',
      instructor: (params.get('instructor') || '').trim(),
      tag: (params.get('tag') || '').trim(),
      search: (params.get('search') || '').trim(),
    },
  })

  if (format === 'csv') {
    const csv = exportIncomeReportCsv(report, exportMode)
    const filename = `odeon-income-${exportMode}-${report.period.today}.csv`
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
  const activeKpis = normalizeCustomKpiCards(rawKpis, INCOME_KPI_CATALOG, INCOME_DEFAULT_KPI_CARDS)
  const kpiValues: Record<string, number | null> = {}
  for (const card of activeKpis) {
    kpiValues[card.id] = evaluateIncomeKpiValue(report, card)
  }

  const page = parsePositiveInt(params.get('page'), 1)
  const pageSize = parsePositiveInt(params.get('pageSize'), 50)
  const pagedTx = paginateReportRows(report.transactions, page, pageSize)
  const pagedBreakdown = paginateReportRows(report.breakdown, page, pageSize)

  return reply({
    unavailable: false,
    tenantId: report.tenantId,
    period: report.period,
    comparison: report.comparison,
    filters: report.filters,
    summary: report.summary,
    kpiValues,
    incompleteData: report.incompleteData,
    availableMethods: report.availableMethods,
    availableInstructors: report.availableInstructors,
    availableTags: report.availableTags,
    pagination: rawView === 'transactions'
      ? {
          page: pagedTx.page,
          pageSize: pagedTx.pageSize,
          totalRows: pagedTx.totalRows,
          totalPages: pagedTx.totalPages,
        }
      : {
          page: pagedBreakdown.page,
          pageSize: pagedBreakdown.pageSize,
          totalRows: pagedBreakdown.totalRows,
          totalPages: pagedBreakdown.totalPages,
        },
    transactions: rawView === 'transactions' ? pagedTx.rows : [],
    breakdown: rawView === 'transactions' ? [] : pagedBreakdown.rows,
  })
}

import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { accountDataReviewEnabled } from '@/lib/account-data-review'
import { parseReportPeriodParams } from '@/lib/reporting-contract'
import { buildProgramMarginReport, exportProgramMarginCsv } from '@/lib/reporting-margin'
import type { PayrollSourceOccurrence, TeacherPayTerm } from '@/lib/reporting-payroll'
import type { TuitionSourceSubscription } from '@/lib/reporting-tuition'

const reply = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: {
    'Cache-Control': 'private, no-store',
    Vary: 'Cookie, Authorization',
  },
})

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
  // Program estimated contribution requires both billing and staff compensation permissions.
  const access = await authorizeTenantRequest(request, {
    permission: PERMISSIONS.billingRead,
    allowDemo: false,
  })
  if (!access.ok) return reply({ error: access.error }, access.status)

  const actor = access.context
  const owner = actor?.roleKey === 'owner'
  if (!actor || (!owner && !actor.permissions.has(PERMISSIONS.staffManage))) {
    return reply({ error: 'Financial and teaching cost permissions required.' }, 403)
  }

  const url = new URL(request.url)
  const params = url.searchParams
  const periodSpec = parseReportPeriodParams(params)
  if ('error' in periodSpec) return reply({ error: periodSpec.error }, 400)

  const format = (params.get('format') || 'json').trim().toLowerCase()
  if (format !== 'json' && format !== 'csv') return reply({ error: 'Unsupported format.' }, 400)

  if (accountDataReviewEnabled()) {
    return reply({ unavailable: true })
  }

  const [tuitionRes, payrollRes] = await Promise.all([
    supabaseAdmin.rpc('read_reporting_tuition', { p_tenant: access.tenantId }),
    supabaseAdmin.rpc('read_reporting_payroll', { p_tenant: access.tenantId }),
  ])

  if (tuitionRes.error?.code === 'PGRST202' || payrollRes.error?.code === 'PGRST202') {
    return reply({ unavailable: true })
  }
  if (tuitionRes.error || payrollRes.error || !tuitionRes.data || !payrollRes.data) {
    return reply({ error: 'Program contribution report is unavailable. Try again.' }, 503)
  }

  const tuitionPayload = tuitionRes.data as { subscriptions?: unknown }
  const payrollPayload = payrollRes.data as { occurrences?: unknown; payTerms?: unknown }
  const subscriptions = Array.isArray(tuitionPayload.subscriptions)
    ? tuitionPayload.subscriptions as TuitionSourceSubscription[]
    : []
  const occurrences = Array.isArray(payrollPayload.occurrences)
    ? payrollPayload.occurrences as PayrollSourceOccurrence[]
    : []
  const payTerms = Array.isArray(payrollPayload.payTerms)
    ? payrollPayload.payTerms as TeacherPayTerm[]
    : []
  const timeZone = await resolveSchoolTimeZone(access.tenantId)

  const report = buildProgramMarginReport(subscriptions, occurrences, payTerms, {
    tenantId: access.tenantId,
    period: periodSpec,
    timeZone,
  })

  if (format === 'csv') {
    const csv = exportProgramMarginCsv(report)
    const filename = `odeon-program-contribution-${report.forecastWindow.today}.csv`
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

  return reply({
    unavailable: false,
    ...report,
  })
}

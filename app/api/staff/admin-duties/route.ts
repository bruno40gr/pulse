import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { administrativeDutiesError, saveAdministrativeDuties } from '@/beta-source/lib/administrative-time-duties'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' } })
async function load(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return { response: reply({ error: access.error }, access.status) }
  if (access.context?.roleKey !== 'owner') return { response: reply({ error: 'Administrative duties require the school owner.' }, 403) }
  if (process.env.ENABLE_OPERATIONAL_ADMIN_ASSIGNMENTS !== 'true' || process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true') return { response: reply({ error: 'Administrative assignments are not enabled.' }, 404) }
  const params = new URL(request.url).searchParams
  if (params.getAll('tenant').length !== 1 || [...params.keys()].some(key => key !== 'tenant')) return { response: reply({ error: 'Select one school.' }, 400) }
  const { data, error } = await supabaseAdmin.from('academy_workspaces').select('revision,state').eq('tenant_id', access.tenantId).maybeSingle()
  if (error || !data || !Number.isSafeInteger(data.revision) || data.revision < 0 || !data.state?.setup || administrativeDutiesError(data.state.setup.adminResponsibilities)) return { response: reply({ error: 'Saved administrative duties require review.' }, 503) }
  return { access, data, duties: (data.state.setup.adminResponsibilities || []) as SetupRecord[] }
}
export async function GET(request: Request) {
  try {
    const result = await load(request)
    if (result.response) return result.response
    return reply({ revision: result.data.revision, duties: result.duties })
  } catch { return reply({ error: 'Administrative duties could not be loaded.' }, 503) }
}
export async function PUT(request: Request) {
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin settings writes are not allowed.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'Use JSON.' }, 415)
  try {
    const result = await load(request)
    if (result.response) return result.response
    const raw = await request.text()
    if (raw.length > 200_000) return reply({ error: 'Administrative duties are too large.' }, 413)
    let body
    try { body = JSON.parse(raw) } catch { return reply({ error: 'Invalid administrative duties.' }, 400) }
    if (!body || Object.keys(body).sort().join(',') !== 'duties,revision' || !Number.isSafeInteger(body.revision) || body.revision < 0 || !Array.isArray(body.duties) || administrativeDutiesError(body.duties)) return reply({ error: 'Review administrative duties.' }, 400)
    if (body.revision !== result.data.revision) return reply({ error: 'School settings changed. Reopen administrative time before saving.' }, 409)
    // Only names and enabled state may change on existing identities. Preserve
    // unknown fields and archive removed records, including historical duties.
    const previous = result.duties
    const draft = body.duties.filter((row: SetupRecord) => row.values.enabled !== 'No').map((row: SetupRecord) => {
      const saved = previous.find(item => item.id === row.id)
      return { ...(saved || { id: row.id }), values: { ...saved?.values, name: row.values.name, enabled: 'Yes' } }
    })
    const duties = saveAdministrativeDuties(previous, draft)
    if (JSON.stringify(duties) === JSON.stringify(previous)) return reply({ revision: body.revision, duties, unchanged: true })
    const state = { ...result.data.state, setup: { ...result.data.state.setup, adminResponsibilities: duties } }
    const { data, error } = await supabaseAdmin.rpc('save_authorized_academy_workspace', { p_tenant: result.access.tenantId, p_actor: result.access.context!.membershipId, p_auth_source: result.access.context!.authSource, p_revision: body.revision, p_state: state })
    if (error) return reply({ error: error.code === 'P0001' ? 'Duties were not saved. Existing scheduling protections require a reviewed settings release before these changes can be made.' : 'Administrative duties could not be saved.' }, error.code === 'P0001' ? 422 : 503)
    if (data?.conflict) return reply({ error: 'School settings changed. Reopen administrative time before saving.' }, 409)
    if (data?.revision !== body.revision + 1) return reply({ error: 'Save was not confirmed. Reopen administrative time before retrying.' }, 503)
    return reply({ revision: data.revision, duties })
  } catch { return reply({ error: 'Administrative duties could not be saved. Reopen administrative time before retrying.' }, 503) }
}
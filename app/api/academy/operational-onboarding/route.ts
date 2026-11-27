import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { validateTeacherExceptions } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { readCatalogueSettings } from '@/lib/school-catalogue-settings'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
async function authorize(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return { response: reply({ error: access.error }, access.status) }
  if (access.context?.roleKey !== 'owner') return { response: reply({ error: 'School scheduling settings require the account owner.' }, 403) }
  if (process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true' && process.env.ENABLE_CONNECTED_SCHOOL_ONBOARDING !== 'true') return { response: reply({ error: 'Not found.' }, 404) }
  const params = new URL(request.url).searchParams
  if ([...params.keys()].some(k => k !== 'tenant') || params.getAll('tenant').length !== 1) return { response: reply({ error: 'Choose one school.' }, 400) }
  return { identity: { p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource } }
}
export async function GET(request: Request) {
  const access = await authorize(request)
  if (access.response) return access.response
  try {
    const { data, error } = await supabaseAdmin.rpc('operational_onboarding_gateway', { ...access.identity, p_action: 'read' })
    if (error || !data || !Number.isSafeInteger(data.revision) || !Array.isArray(data.instructors) || !Array.isArray(data.series)) return reply({ error: 'School scheduling storage is unavailable. Check its migrations.' }, 503)
    return reply(data)
  } catch { return reply({ error: 'School scheduling settings could not be loaded.' }, 503) }
}
export async function PUT(request: Request) {
  const access = await authorize(request)
  if (access.response) return access.response
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin settings writes are not allowed.' }, 403)
  try {
    const raw = await request.text()
    if (raw.length > 2_000_000) return reply({ error: 'School settings are too large.' }, 413)
    const body = JSON.parse(raw)
    if (!body || Object.keys(body).sort().join(',') !== 'revision,setup' || !Number.isSafeInteger(body.revision) || body.revision < 0 || !body.setup || typeof body.setup !== 'object' || Array.isArray(body.setup)) return reply({ error: 'Invalid school settings or revision.' }, 400)
    try { readCatalogueSettings(body.setup) } catch { return reply({ error: 'Invalid saved catalogue settings. No settings were saved.' }, 422) }
    if (Array.isArray(body.setup.teachers)) {
      for (const teacher of body.setup.teachers) {
        if (!teacher || typeof teacher.id !== 'string' || !teacher.values || typeof teacher.values !== 'object' || Array.isArray(teacher.values) || Object.values(teacher.values).some(v => typeof v !== 'string')) return reply({ error: 'Invalid native instructor settings.' }, 400)
        const error = validateTeacherExceptions(teacher.values)
        if (error) return reply({ error }, 422)
      }
    }
    const { data, error } = await supabaseAdmin.rpc('operational_onboarding_gateway', { ...access.identity, p_action: 'save', p_revision: body.revision, p_setup: body.setup })
    if (error) return reply({ error: error.code === 'P0001' ? 'Settings were not saved. Check room identities, capacities, services, native teachers and calendar review fields.' : 'School settings storage is unavailable.' }, error.code === 'P0001' ? 422 : 503)
    if (data?.conflict) return reply({ error: 'School settings changed. Reload before saving again.' }, 409)
    if (!Number.isSafeInteger(data?.revision) || data.revision !== body.revision + 1) return reply({ error: 'Save was not confirmed. Reload before retrying.' }, 503)
    return reply(data)
  } catch { return reply({ error: 'Invalid school settings. Reload before retrying.' }, 400) }
}
import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { readNativeInstructors } from '@/lib/school-native-instructors'
import { staffWorkFields, staffWorkSettingsError } from '@/lib/staff-work-settings'
import { administrativeDutiesError } from '@/beta-source/lib/administrative-time-duties'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
async function load(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return { response: reply({ error: access.error }, access.status) }
  if (access.context?.roleKey !== 'owner') return { response: reply({ error: 'Staff scheduling settings require the account owner.' }, 403) }
  if (process.env.ENABLE_CONNECTED_SCHOOL_ONBOARDING !== 'true' && process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true') return { response: reply({ error: 'Not found.' }, 404) }
  const params = new URL(request.url).searchParams
  const person = params.get('person') || ''
  if ([...params.keys()].some(key => !['tenant', 'person'].includes(key)) || params.getAll('tenant').length !== 1 || params.getAll('person').length !== 1 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(person)) return { response: reply({ error: 'Choose one staff member and school.' }, 400) }
  const identity = { p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource }
  const { data, error } = await supabaseAdmin.rpc('operational_onboarding_gateway', { ...identity, p_action: 'read' })
  if (error || !data || !Number.isSafeInteger(data.revision) || data.revision < 0) return { response: reply({ error: 'Saved school settings are unavailable.' }, 503) }
  if (data.setup == null) return { response: reply({ error: 'Saved school settings must be reconciled before editing staff availability.' }, 422) }
  if (typeof data.setup !== 'object' || Array.isArray(data.setup)) return { response: reply({ error: 'Saved school settings require review.' }, 503) }
  const setup = data.setup as Record<string, SetupRecord[]>
  if (administrativeDutiesError(setup.adminResponsibilities)) return { response: reply({ error: 'Saved administrative duties require review.' }, 503) }
  if (!['school', 'teachers', 'services', 'locations', 'policies'].every(key => Array.isArray(setup[key]) && setup[key].every(row => row && typeof row.id === 'string' && row.values && typeof row.values === 'object' && !Array.isArray(row.values) && Object.values(row.values).every(value => typeof value === 'string')))) return { response: reply({ error: 'Saved school settings require review.' }, 503) }
  const timezone = setup.school[0]?.values.timezone
  if (typeof timezone !== 'string' || !timezone.includes('/')) return { response: reply({ error: 'Save the school timezone before editing staff availability.' }, 422) }
  new Intl.DateTimeFormat('en', { timeZone: timezone }).format()
  const instructors = readNativeInstructors(data.instructors)
  const instructor = instructors.find(row => row.id === person.toLowerCase())
  if (!instructor) return { response: reply({ error: 'Staff member is not an active instructor in this school.' }, 404) }
  const matches = setup.teachers.filter(row => row.id === instructor.id)
  if (matches.length > 1) return { response: reply({ error: 'Staff identity requires review.' }, 409) }
  // Never make a blank replacement for an unlinked legacy teacher profile.
  if (!matches.length && setup.teachers.some(row => !instructors.some(native => native.id === row.id))) return { response: reply({ error: 'Saved teacher identities must be reconciled before adding staff work settings.' }, 409) }
  const record: SetupRecord = matches[0] || { id: instructor.id, values: { name: instructor.name, availability: '[]', availabilityWeeks: '[]', availabilityOverrides: '[]', timeOff: '[]' } }
  return { identity, revision: data.revision as number, setup, record }
}
export async function GET(request: Request) {
  try {
    const result = await load(request)
    if (result.response) return result.response
    return reply({ revision: result.revision, record: result.record, setup: { school: result.setup.school, services: result.setup.services, locations: result.setup.locations, policies: result.setup.policies, adminResponsibilities: result.setup.adminResponsibilities || [] } })
  } catch { return reply({ error: 'Staff settings could not be loaded.' }, 503) }
}
export async function PUT(request: Request) {
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin settings writes are not allowed.' }, 403)
  try {
    const result = await load(request)
    if (result.response) return result.response
    const raw = await request.text()
    if (raw.length > 200_000) return reply({ error: 'Staff settings are too large.' }, 413)
    let body
    try { body = JSON.parse(raw) } catch { return reply({ error: 'Invalid staff settings.' }, 400) }
    if (!body || Object.keys(body).sort().join(',') !== 'revision,values' || !Number.isSafeInteger(body.revision) || body.revision < 0 || !body.values || typeof body.values !== 'object' || Array.isArray(body.values) || Object.entries(body.values).some(([key, value]) => !staffWorkFields.some(field => field === key) || typeof value !== 'string')) return reply({ error: 'Invalid staff settings.' }, 400)
    if (body.revision !== result.revision) return reply({ error: 'School settings changed. Reopen this profile before saving.' }, 409)
    const values = { ...result.record.values, ...body.values }
    const validation = staffWorkSettingsError(values, result.setup, result.record.values)
    if (validation) return reply({ error: validation }, 422)
    const { data, error } = await supabaseAdmin.rpc('save_staff_work_settings', { ...result.identity, p_revision: body.revision, p_person: result.record.id, p_values: body.values })
    if (error) return reply({ error: error.code === 'P0001' ? 'Staff settings were not saved. Review qualifications, availability and existing lessons.' : 'Staff settings storage is unavailable.' }, error.code === 'P0001' ? 422 : 503)
    if (data?.conflict) return reply({ error: 'School settings changed. Reopen this profile before saving.' }, 409)
    if (data?.revision !== body.revision + 1 && !(data?.unchanged === true && data.revision === body.revision)) return reply({ error: 'Save was not confirmed. Reopen this profile before retrying.' }, 503)
    return reply({ revision: data.revision, ...(data.unchanged === true ? { unchanged: true } : {}) })
  } catch { return reply({ error: 'Staff settings could not be saved. Reopen this profile before retrying.' }, 503) }
}
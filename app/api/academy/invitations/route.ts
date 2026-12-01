import { NextResponse } from 'next/server'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { uuid } from '@/lib/enrollment/native-enrollment'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const email = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
const version = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(value)

async function accessFor(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return { response: reply({ error: access.error }, access.status) }
  if (access.context?.roleKey !== 'owner') return { response: reply({ error: 'Invitations require the school owner.' }, 403) }
  if (process.env.ENABLE_NATIVE_ENROLLMENT !== 'true') return { response: reply({ error: 'Enrollment invitations are not enabled.' }, 404) }
  const params = new URL(request.url).searchParams
  if (params.getAll('tenant').length !== 1 || [...params.keys()].some(key => key !== 'tenant')) return { response: reply({ error: 'Choose one school.' }, 400) }
  return { rpc: { p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource } }
}

/** Published terms are immutable; the picker only needs versions, never drafts. */
export async function GET(request: Request) {
  const access = await accessFor(request)
  if (access.response) return access.response
  try {
    const { data, error } = await supabaseAdmin.from('terms_versions').select('version,published_at').eq('tenant_id', access.rpc.p_tenant).order('published_at', { ascending: false }).limit(50)
    if (error) return reply({ error: 'Published terms are unavailable. Check the invitations migration.' }, 503)
    if (!Array.isArray(data)) return reply({ error: 'Published terms require review.' }, 503)
    return reply({ terms: data })
  } catch { return reply({ error: 'Published terms could not be loaded.' }, 503) }
}

export async function POST(request: Request) {
  const access = await accessFor(request)
  if (access.response) return access.response
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin invitation writes are not allowed.' }, 403)
  try {
    const raw = await request.text()
    if (raw.length > 210000) return reply({ error: 'Terms or invitation are too large.' }, 413)
    const body = JSON.parse(raw)
    if (body?.action === 'publish_terms') {
      if (Object.keys(body).sort().join(',') !== 'action,body,version' || !version(body.version) || typeof body.body !== 'string' || body.body.trim().length < 20 || body.body.length > 200000) return reply({ error: 'Enter a version and the full terms text.' }, 400)
      const { data, error } = await supabaseAdmin.rpc('publish_terms_version', { ...access.rpc, p_version: body.version, p_body: body.body })
      if (error) return reply({ error: error.code === 'P0001' ? 'That terms version is already published. Publish the change as a new version.' : 'Terms could not be published.' }, error.code === 'P0001' ? 409 : 503)
      if (data?.version !== body.version) return reply({ error: 'Terms publication was not confirmed.' }, 503)
      return reply(data)
    }
    if (body?.action !== 'invite') return reply({ error: 'Invalid invitation action.' }, 400)
    const required = ['account_id', 'action', 'email', 'person_id', 'terms_version'], keys = Object.keys(body)
    if (!required.every(key => keys.includes(key)) || keys.some(key => ![...required, 'hours'].includes(key)) || !uuid(body.account_id) || !uuid(body.person_id) || !email(body.email) || !version(body.terms_version) || body.hours !== undefined && (!Number.isSafeInteger(body.hours) || body.hours < 1 || body.hours > 720)) return reply({ error: 'Choose the account holder, email and published terms version.' }, 400)
    const id = randomUUID(), token = randomBytes(32).toString('hex'), tokenHash = createHash('sha256').update(token).digest('hex')
    const { data, error } = await supabaseAdmin.rpc('create_account_invitation', { ...access.rpc, p_id: id, p_account: body.account_id, p_person: body.person_id, p_email: body.email.trim(), p_token_hash: tokenHash, p_terms_version: body.terms_version, p_hours: body.hours ?? 168 })
    if (error) return reply({ error: error.code === 'P0001' ? 'That person cannot be invited for this account. Check the account holder, existing invitation and published terms.' : 'The invitation could not be saved.' }, error.code === 'P0001' ? 409 : 503)
    if (data?.id !== id) return reply({ error: 'Invitation was not confirmed.' }, 503)
    // The raw token is returned once and never stored.
    return reply({ id, expires_at: data.expires_at, terms_version: data.terms_version, accept_path: `/register/accept?token=${token}` })
  } catch { return reply({ error: 'Invalid invitation request.' }, 400) }
}

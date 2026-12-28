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

// Keep invitation secrets out of staff inboxes, responses and client-supplied origins.
function mailFor(tenant: string) {
  const key = process.env.FAMILY_TERMS_RESEND_KEY
  const from = process.env.FAMILY_TERMS_FROM
  const origin = process.env.FAMILY_TERMS_ORIGIN
  if (process.env.FAMILY_TERMS_TENANT !== tenant || !key || !email(from) || !origin ||
      !/^https:\/\/[a-z0-9.-]+$/i.test(origin)) return null
  return { from, origin, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' } }
}

/** Published terms are immutable; the picker only needs versions, never drafts. */
export async function GET(request: Request) {
  const access = await accessFor(request)
  if (access.response) return access.response
  try {
    const { data, error } = await supabaseAdmin.from('terms_versions').select('version,published_at').eq('tenant_id', access.rpc.p_tenant).order('published_at', { ascending: false }).limit(50)
    if (error) return reply({ error: 'Published terms are unavailable. Check the invitations migration.' }, 503)
    if (!Array.isArray(data)) return reply({ error: 'Published terms require review.' }, 503)
    return reply({ terms: data, canSend: Boolean(mailFor(access.rpc.p_tenant)) && access.rpc.p_auth_source === 'supabase' })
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
    if (body?.action === 'review') {
      if (Object.keys(body).sort().join(',') !== 'action,page,version' ||
          !(body.version === null || version(body.version)) || !Number.isSafeInteger(body.page) ||
          body.page < 0 || body.page > 100000) return reply({ error: 'Choose a published version and page.' },400)
      const { data, error } = await supabaseAdmin.rpc('family_terms_review', {
        ...access.rpc, p_version: body.version, p_page: body.page,
      })
      if (error || !data || (body.version && data.version !== body.version))
        return reply({ error: 'Terms history is unavailable.' },503)
      return reply({ ...data, canSend: Boolean(mailFor(access.rpc.p_tenant)) && access.rpc.p_auth_source === 'supabase' })
    }
    if (body?.action === 'delivery') {
      const mail = mailFor(access.rpc.p_tenant)
      if (!mail || !uuid(body.id)) return reply({ error: 'Delivery tracking unavailable.' },400)
      const { data, error } = await supabaseAdmin.from('account_invitations').select('delivery_id')
        .eq('tenant_id', access.rpc.p_tenant).eq('id',body.id).maybeSingle()
      if (error || !uuid(data?.delivery_id)) return reply({ error: 'No delivery record.' },404)
      try {
        const response = await fetch('https://api.resend.com/emails/' + data.delivery_id, {
          headers: mail.headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
        })
        const event = await response.json()
        if (!response.ok || event.id !== data.delivery_id) throw Error()
        const status = ['delivered','opened','clicked'].includes(event.last_event) ? 'Delivered'
          : ['bounced','failed','suppressed','complained'].includes(event.last_event) ? 'Delivery problem'
          : 'Delivery unconfirmed'
        return reply({ status })
      } catch { return reply({ error: 'Delivery unconfirmed.' },503) }
    }
    if (body?.action !== 'invite') return reply({ error: 'Invalid invitation action.' }, 400)
    const required = ['account_id', 'action', 'email', 'person_id', 'terms_version'], keys = Object.keys(body)
    if (!required.every(key => keys.includes(key)) || keys.some(key => ![...required, 'hours'].includes(key)) || !uuid(body.account_id) || !uuid(body.person_id) || !email(body.email) || !version(body.terms_version) || body.hours !== undefined && (!Number.isSafeInteger(body.hours) || body.hours < 1 || body.hours > 720)) return reply({ error: 'Choose the account holder, email and published terms version.' }, 400)
    const mail = mailFor(access.rpc.p_tenant)
    if (!mail || access.rpc.p_auth_source !== 'supabase') return reply({ error: 'Private family email delivery is not configured.' },503)
    const id = randomUUID(), token = randomBytes(32).toString('hex'), tokenHash = createHash('sha256').update(token).digest('hex')
    const { data, error } = await supabaseAdmin.rpc('create_family_terms_invitation', { ...access.rpc, p_id: id, p_account: body.account_id, p_person: body.person_id, p_email: body.email.trim(), p_token_hash: tokenHash, p_terms_version: body.terms_version, p_hours: body.hours ?? 168 })
    if (error) return reply({ error: error.code === 'P0001' ? 'That person cannot be invited for this account. Check the account holder, existing invitation and published terms.' : 'The invitation could not be saved.' }, error.code === 'P0001' ? 409 : 503)
    if (data?.id !== id) return reply({ error: 'Invitation was not confirmed.' }, 503)
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { ...mail.headers, 'Idempotency-Key': id }, redirect: 'error',
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({ from: mail.from, to: [body.email.trim()], subject: 'Review your enrollment agreement',
          text: 'Please review and accept the enrollment terms (' + body.terms_version + ') using this private, single-use link. Do not forward it.\n\n'
            + mail.origin + '/register/accept#token=' + token }),
      })
      const delivery = await response.json()
      if (!response.ok || !uuid(delivery.id)) throw Error()
      const saved = await supabaseAdmin.from('account_invitations').update({ delivery_id: delivery.id })
        .eq('tenant_id',access.rpc.p_tenant).eq('id',id).select('id').maybeSingle()
      if (saved.error || saved.data?.id !== id) return reply({ error: 'Delivery tracking could not be saved. Check the invitation before retrying.' },503)
      return reply({ id, expires_at: data.expires_at, terms_version: data.terms_version, submitted: true })
    } catch {
      await supabaseAdmin.from('account_invitations').update({ delivery_failed: true })
        .eq('tenant_id',access.rpc.p_tenant).eq('id',id)
      return reply({ error: 'Delivery could not be confirmed. Create another invitation.' },503)
    }
  } catch { return reply({ error: 'Invalid invitation request.' }, 400) }
}

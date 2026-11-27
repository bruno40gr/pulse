import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { operationalCalendarSecret, operationalCalendarUuid, signCalendarPreview, verifyCalendarPreview } from '@/lib/operational-calendar-correction'
import { calendarProvision, provisionApproval, validProvisionResult } from '@/lib/operational-calendar-provision'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  if (access.context?.roleKey !== 'owner') return reply({ error: 'Schedule provisioning requires the account owner.' }, 403)
  if (process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true' || process.env.ENABLE_OPERATIONAL_CALENDAR_PROVISIONING !== 'true') return reply({ error: 'Schedule provisioning is not enabled.' }, 404)
  const secret = operationalCalendarSecret()
  if (!secret) return reply({ error: 'Schedule review is unavailable.' }, 503)
  const { id } = await params
  const query = new URL(request.url).searchParams
  if (!operationalCalendarUuid(id) || query.getAll('tenant').length !== 1 || [...query.keys()].some(k => k !== 'tenant')) return reply({ error: 'Choose one student and school.' }, 400)
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin provisioning is not allowed.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'Use a JSON provisioning request.' }, 415)
  try {
    const raw = await request.text()
    if (raw.length > 16000) return reply({ error: 'Provisioning request is too large.' }, 413)
    let body
    try { body = JSON.parse(raw) } catch { return reply({ error: 'Invalid provisioning request.' }, 400) }
    if (!body || typeof body !== 'object' || Array.isArray(body) || !['preview', 'apply'].includes(body.action) || Object.keys(body).sort().join(',') !== (body.action === 'preview' ? 'action,proposal' : 'action,preview_token,proposal')) return reply({ error: 'Invalid provisioning action.' }, 400)
    const proposal = calendarProvision(body.proposal)
    if (!proposal) return reply({ error: 'Invalid schedule proposal.' }, 400)
    const identity = { tenantId: access.tenantId, membershipId: access.context.membershipId, authSource: access.context.authSource }
    const approval = provisionApproval(id, proposal)
    const fingerprint = body.action === 'apply' ? verifyCalendarPreview(body.preview_token, identity, approval, secret) : null
    if (body.action === 'apply' && !fingerprint) return reply({ error: 'Provisioning preview is invalid or expired. Review again.' }, 409)
    const { data, error } = await supabaseAdmin.rpc('operational_calendar_provision_gateway', { p_tenant: identity.tenantId, p_actor: identity.membershipId, p_auth_source: identity.authSource, p_person: id, p_action: body.action, p_proposal: proposal, ...(fingerprint ? { p_preview_fingerprint: fingerprint } : {}) })
    if (error) {
      if (error.code !== 'P0001') return reply({ error: 'Provisioning storage is unavailable or requires review. Reload before retrying.' }, 503)
      if (['Stale school settings revision', 'Provisioning preview changed; review again', 'Schedule already provisioned'].includes(error.message)) return reply({ error: 'The subscription, settings or schedule changed. Reload and review again.' }, 409)
      if (error.message === 'School owner authorization required') return reply({ error: 'Owner authorization could not be verified.' }, 403)
      return reply({ error: 'Schedule was not created. Review the active private enrollment and source identities, room/service capacity, availability, time off, conflicts and commitment horizon.' }, 422)
    }
    if (!validProvisionResult(data, proposal, body.action === 'preview')) return reply({ error: 'Provisioning was not confirmed. Reload before retrying.' }, 503)
    return body.action === 'preview' ? reply({ preview: data, preview_token: signCalendarPreview(identity, approval, data.fingerprint!, secret), expires_in_seconds: 300 }) : reply(data)
  } catch { return reply({ error: 'Schedule provisioning is unavailable. Reload before retrying.' }, 503) }
}
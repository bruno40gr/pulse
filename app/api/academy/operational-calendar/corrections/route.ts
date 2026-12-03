import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const actions = ['preview', 'apply'] as const

/** A refusal the caller can act on, rather than a generic failure. */
function rejection(message: string) {
  if (message === 'Calendar resource overlap') return 'That time is already taken for this teacher, room or student.'
  if (message === 'Stale calendar revision') return 'This schedule changed since it was reviewed. Reload before moving the lesson.'
  if (message === 'Calendar preview changed; review again') return 'The schedule changed while you were reviewing. Review the new options.'
  if (message === 'Calendar owner authorization required') return 'Only the school owner can change the calendar.'
  if (message === 'Lesson not found or no longer movable') return 'That lesson is no longer movable.'
  return null
}

async function accessFor(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return { response: reply({ error: access.error }, access.status) }
  if (access.context?.roleKey !== 'owner') return { response: reply({ error: 'Calendar corrections require the school owner.' }, 403) }
  // The same gate that guards the calendar read and native enrollment.
  if (process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true') return { response: reply({ error: 'Calendar corrections are not enabled.' }, 404) }
  const q = new URL(request.url).searchParams
  if (q.getAll('tenant').length !== 1 || [...q.keys()].some(key => key !== 'tenant')) return { response: reply({ error: 'Choose one school.' }, 400) }
  return {
    identity: { tenantId: access.tenantId, membershipId: access.context.membershipId, authSource: access.context.authSource },
    rpc: { p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource },
  }
}

export async function POST(request: Request) {
  const access = await accessFor(request)
  if (access.response) return access.response
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin calendar changes are not allowed.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'Use JSON.' }, 415)

  try {
    const raw = await request.text()
    if (raw.length > 60000) return reply({ error: 'Calendar change is too large.' }, 413)
    const body = JSON.parse(raw) as Record<string, unknown>
    const action = String(body?.action || '')
    if (!actions.includes(action as typeof actions[number])) return reply({ error: 'Choose preview or apply.' }, 400)

    const base = ['action', 'series_id', 'revision', 'reason', 'scope', 'patch']
    const expected = action === 'apply' ? [...base, 'preview_fingerprint'] : base
    if (Object.keys(body).sort().join(',') !== [...expected].sort().join(',')) return reply({ error: 'Invalid calendar change.' }, 400)
    if (!uuid.test(String(body.series_id || '')) || !Number.isSafeInteger(body.revision) || Number(body.revision) < 0) return reply({ error: 'Invalid calendar change.' }, 400)
    if (typeof body.reason !== 'string' || !body.reason.trim() || body.reason.length > 2000) return reply({ error: 'A reason is required.' }, 400)
    if (typeof body.scope !== 'string' || !body.patch || typeof body.patch !== 'object' || Array.isArray(body.patch)) return reply({ error: 'Invalid calendar change.' }, 400)
    if (action === 'apply' && (typeof body.preview_fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(body.preview_fingerprint))) return reply({ error: 'Review the change again before applying it.' }, 400)

    const { data, error } = await supabaseAdmin.rpc('operational_calendar_gateway', {
      ...access.rpc,
      p_action: action,
      p_series: body.series_id,
      p_revision: body.revision,
      p_reason: body.reason,
      p_scope: body.scope,
      p_patch: body.patch,
      p_preview_fingerprint: action === 'apply' ? body.preview_fingerprint : null,
    })
    if (error) {
      const message = rejection(error.message || '')
      return message ? reply({ error: message }, 409) : reply({ error: 'The calendar change could not be confirmed. Reload and check the lesson before retrying.' }, 503)
    }
    if (!data) return reply({ error: 'The calendar change could not be confirmed. Reload and check the lesson before retrying.' }, 503)
    return reply(data)
  } catch {
    return reply({ error: 'Invalid calendar change.' }, 400)
  }
}

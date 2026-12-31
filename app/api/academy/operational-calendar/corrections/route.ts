import { schedulingFinancialPilot } from '@/lib/scheduling-financial-pilot'
import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { calendarRefusal } from '@/lib/calendar-refusals'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const actions = ['preview', 'apply', 'cancel'] as const

async function accessFor(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return { response: reply({ error: access.error }, access.status) }
  const role = access.context?.roleKey
  const context = access.context
  if (!context || (role !== 'owner' && role !== 'admin')) return { response: reply({ error: 'Calendar corrections require the school owner or an admin.' }, 403) }
  // The same gate that guards the calendar read and native enrollment.
  if (process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true') return { response: reply({ error: 'Calendar corrections are not enabled.' }, 404) }
  const q = new URL(request.url).searchParams
  if (q.getAll('tenant').length !== 1 || [...q.keys()].some(key => key !== 'tenant')) return { response: reply({ error: 'Choose one school.' }, 400) }
  return {
    identity: { tenantId: access.tenantId, membershipId: context.membershipId, authSource: context.authSource },
    rpc: { p_tenant: access.tenantId, p_actor: context.membershipId, p_auth_source: context.authSource },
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

    // A calendar fingerprint alone never authorizes a pilot write.
    if (action !== 'preview' && schedulingFinancialPilot(access.identity.tenantId)) {
      return reply({ error: 'Review the lesson and its financial consequences before confirming.' }, 409)
    }

    const base = ['action', 'series_id', 'revision', 'reason', 'scope', 'patch']
    const expected = action === 'preview' ? base : [...base, 'preview_fingerprint']
    if (Object.keys(body).sort().join(',') !== [...expected].sort().join(',')) return reply({ error: 'Invalid calendar change.' }, 400)
    if (!uuid.test(String(body.series_id || '')) || !Number.isSafeInteger(body.revision) || Number(body.revision) < 0) return reply({ error: 'Invalid calendar change.' }, 400)
    if (typeof body.reason !== 'string' || !body.reason.trim() || body.reason.length > 2000) return reply({ error: 'A reason is required.' }, 400)
    if (typeof body.scope !== 'string' || !body.patch || typeof body.patch !== 'object' || Array.isArray(body.patch)) return reply({ error: 'Invalid calendar change.' }, 400)
    if (action !== 'preview' && (typeof body.preview_fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(body.preview_fingerprint))) return reply({ error: 'Review the change again before applying it.' }, 400)
    // A cancellation is the only path that can owe the family a makeup.
    if (action === 'cancel' && (body.patch as Record<string, unknown>).status !== 'cancelled') return reply({ error: 'A cancellation must cancel the lesson.' }, 400)

    if (action === 'apply' && (body.patch as Record<string, unknown>).status === 'cancelled')
      return reply({ error: 'Use the cancellation action to check the makeup policy.' }, 400)
    if (action === 'cancel' && body.scope !== 'occurrence')
      return reply({ error: 'Select a single lesson to cancel.' }, 400)

    const params = {
      ...access.rpc,
      p_series: body.series_id,
      p_revision: body.revision,
      p_reason: body.reason,
      p_scope: body.scope,
      p_patch: body.patch,
      p_preview_fingerprint: action === 'preview' ? null : body.preview_fingerprint,
    }
    // Cancelling goes through the credit-aware wrapper, which applies through the
    // same gateway first, so authorization and the fingerprint are unchanged.
    const { data, error } = action === 'cancel'
      ? await supabaseAdmin.rpc('cancel_lesson_with_credit', {
        p_tenant: params.p_tenant, p_actor: params.p_actor, p_auth_source: params.p_auth_source,
        p_series: params.p_series, p_revision: params.p_revision, p_reason: params.p_reason,
        p_patch: params.p_patch, p_preview_fingerprint: params.p_preview_fingerprint,
      })
      : await supabaseAdmin.rpc('operational_calendar_gateway', { ...params, p_action: action })
    if (error) {
      // Only P0001 carries a policy refusal; anything else is storage trouble.
      if (error.code !== 'P0001') return reply({ error: 'Operational calendar storage is unavailable or requires review.' }, 503)
      const refusal = calendarRefusal(error.message || '')
      // A known refusal names the fix. An unknown one admits what it cannot say.
      if (refusal) return reply({ error: refusal.error, ...(refusal.configurationRequired ? { configuration_required: true } : {}) }, refusal.status)
      return reply({ error: 'This correction cannot be applied. Review its scope, ownership, lifecycle and resource conflicts.' }, 422)
    }
    if (!data) return reply({ error: 'The calendar change could not be confirmed. Reload and check the lesson before retrying.' }, 503)
    return reply(data)
  } catch {
    return reply({ error: 'Invalid calendar change.' }, 400)
  }
}

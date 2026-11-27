import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { calendarCorrection, calendarCorrectionRpc, operationalCalendarSecret, operationalCalendarUuid, signCalendarPreview, verifyCalendarPreview } from '@/lib/operational-calendar-correction'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
async function accessFor(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return { response: reply({ error: access.error }, access.status) }
  if (access.context?.roleKey !== 'owner') return { response: reply({ error: 'Calendar corrections require the account owner.' }, 403) }
  if (process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true') return { response: reply({ error: 'Operational calendar corrections are not enabled.' }, 404) }
  const secret = operationalCalendarSecret()
  if (!secret) return { response: reply({ error: 'Operational calendar review is unavailable.' }, 503) }
  return { identity: { tenantId: access.tenantId, membershipId: access.context.membershipId, authSource: access.context.authSource }, secret }
}
function databaseError(error: { message?: string; code?: string }) {
  const message = error.message || ''
  if (error.code !== 'P0001') return reply({ error: 'Operational calendar storage is unavailable or requires review.' }, 503)
  if (message === 'Stale calendar revision' || message === 'Calendar preview changed; review again' || message === 'Reversal would overwrite later edits') return reply({ error: 'The schedule or preview changed. Reload and review again.' }, 409)
  if (message === 'Calendar owner authorization required') return reply({ error: 'Calendar owner authorization could not be verified.' }, 403)
  if (message === 'Calendar series unavailable' || message === 'Occurrence unavailable') return reply({ error: 'The requested calendar record is unavailable.' }, 404)
  const policyErrors: Record<string, string> = {
    'Room capacity exceeded (all occupants including staff)': 'This lesson exceeds the saved room capacity. Count students, teachers and other occupants; choose a larger room or correct the reviewed headcount.',
    'Outside teacher availability': 'This time is outside the instructor’s saved availability. Choose an available time or review school onboarding.',
    'Teacher time off': 'The instructor has time off during this lesson.',
    'External reservation conflict': 'The instructor or room has another saved reservation at this time.',
    'Room does not support this service': 'The selected room is not configured for this lesson’s service.',
    'Exact room capacity required': 'This room has no confirmed capacity. Save its exact capacity in school onboarding first.',
    'Room identity requires owner review': 'Bind this calendar room to its saved onboarding room before scheduling.',
    'Native teacher availability required': 'Select this native instructor and save their availability in school onboarding first.',
    'Existing commitments must be reviewed through the booking horizon': 'The proposed schedule extends beyond the dates reviewed for existing commitments. Review those dates in school onboarding first.',
    'Session service and total occupants require owner review': 'Review this lesson’s service and total occupants in school onboarding first.',
  }
  if (policyErrors[message]) return reply({ error: policyErrors[message], configuration_required: true }, 422)
  if (['Saved school settings required before scheduling', 'Saved school timezone requires verification', 'School resource verification required before scheduling'].includes(message)) return reply({ error: 'Scheduling is blocked until saved school settings, timezone and resource identities are verified. Calendar cancellation remains available.', configuration_required: true }, 422)
  // Do not echo arbitrary SQL errors, identifiers or source data.
  return reply({ error: 'This correction cannot be applied. Review its scope, ownership, lifecycle and resource conflicts.' }, 422)
}

/** Explicit series read, not historical snapshot hydration or school-wide discovery. */
export async function GET(request: Request) {
  const access = await accessFor(request)
  if (access.response) return access.response
  const params = new URL(request.url).searchParams
  const series = params.get('series_id')
  if (params.get('view') === 'list' && params.getAll('view').length === 1 && [...params.keys()].every(key => ['tenant', 'view'].includes(key))) {
    try {
      const { data, error } = await supabaseAdmin.rpc('operational_calendar_gateway', { p_tenant: access.identity.tenantId, p_actor: access.identity.membershipId, p_auth_source: access.identity.authSource, p_action: 'list' })
      if (error) return databaseError(error)
      if (!Array.isArray(data) || data.length > 500 || data.some(row => !operationalCalendarUuid(row?.id) || typeof row.source_subscription_id !== 'string' || typeof row.source_client_id !== 'string' || typeof row.timezone !== 'string')) return reply({ error: 'Stored calendar directory requires review.' }, 503)
      return reply({ series: data })
    } catch { return reply({ error: 'Operational calendar storage is unavailable.' }, 503) }
  }
  const lifecycleReview = params.get('view') === 'lifecycle'
  if (params.getAll('series_id').length !== 1 || !operationalCalendarUuid(series) || (params.has('view') && (!lifecycleReview || params.getAll('view').length !== 1)) || [...params.keys()].some(key => !['tenant', 'series_id', 'view'].includes(key))) return reply({ error: 'Select one valid operational series.' }, 400)
  try {
    const { data, error } = await supabaseAdmin.rpc('operational_calendar_gateway', { p_tenant: access.identity.tenantId, p_actor: access.identity.membershipId, p_auth_source: access.identity.authSource, p_action: lifecycleReview ? 'review_lifecycle' : 'read', p_series: series })
    if (error) return databaseError(error)
    if (!data || data.id !== series || !Number.isSafeInteger(data.revision) || data.revision < 0 || !Array.isArray(data.segments) || !Array.isArray(data.occurrences)) return reply({ error: 'Stored calendar requires review.' }, 503)
    return reply({ series: data })
  } catch { return reply({ error: 'Operational calendar storage is unavailable.' }, 503) }
}

/** Preview and apply share the exact request; identity is never accepted in the body. */
export async function POST(request: Request) {
  const access = await accessFor(request)
  if (access.response) return access.response
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin calendar requests are not allowed.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'Use a JSON calendar request.' }, 415)
  try {
    const raw = await request.text()
    if (raw.length > 16000) return reply({ error: 'Calendar request is too large.' }, 413)
    let body
    try { body = JSON.parse(raw) } catch { return reply({ error: 'Invalid calendar request.' }, 400) }
    if (!body || typeof body !== 'object' || Array.isArray(body) || !['preview', 'apply'].includes(body.action) || Object.keys(body).sort().join(',') !== (body.action === 'preview' ? 'action,correction' : 'action,correction,preview_token')) return reply({ error: 'Invalid calendar action.' }, 400)
    const correction = calendarCorrection(body.correction)
    if (!correction) return reply({ error: 'Invalid calendar correction fields or scope.' }, 400)
    const args = calendarCorrectionRpc(access.identity, correction)
    if (body.action === 'preview') {
      const { data, error } = await supabaseAdmin.rpc('operational_calendar_gateway', { ...args, p_action: 'preview' })
      if (error) return databaseError(error)
      if (!data || data.version !== 1 || data.scope !== correction.scope || data.before?.id !== correction.series_id || data.before?.revision !== correction.revision || data.after?.id !== correction.series_id || data.after?.revision !== correction.revision + 1 || typeof data.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(data.fingerprint)) return reply({ error: 'Calendar preview could not be verified.' }, 503)
      return reply({ preview: data, preview_token: signCalendarPreview(access.identity, correction, data.fingerprint, access.secret), expires_in_seconds: 300 })
    }
    const fingerprint = verifyCalendarPreview(body.preview_token, access.identity, correction, access.secret)
    if (!fingerprint) return reply({ error: 'Calendar preview is invalid or expired. Review again.' }, 409)
    const { data, error } = await supabaseAdmin.rpc('operational_calendar_gateway', { ...args, p_action: 'apply', p_preview_fingerprint: fingerprint })
    if (error) return databaseError(error)
    if (!data || data.revision !== correction.revision + 1 || !operationalCalendarUuid(data.change_id)) return reply({ error: 'Storage did not confirm the correction. Reload before retrying.' }, 503)
    return reply({ revision: data.revision, change_id: data.change_id })
  } catch { return reply({ error: 'Operational calendar correction is unavailable. Reload before retrying.' }, 503) }
}
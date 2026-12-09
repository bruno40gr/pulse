import { NextResponse } from 'next/server'
import { uuid } from '@/lib/enrollment/native-enrollment'
import { PERMISSIONS } from '@/lib/permissions'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { eventBookingProposal } from '@/lib/events/event-booking-proposal'
import { restoreEventDraft } from '@/lib/events/event-drafts'
import { eventCatalogue } from '@/lib/events/event-catalogue'

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: {
  'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization',
} })

async function draft(request: Request, write: boolean) {
  if (process.env.ENABLE_OPERATIONAL_EVENTS !== 'true') return reply({ error: 'Events are not enabled.' }, 404)
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.schedulingManage, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  if (!access.context) return reply({ error: 'A staff account is required.' }, 403)
  const params = new URL(request.url).searchParams
  const id = params.get('draft_id')
  if ((id !== null && !uuid(id)) || params.getAll('draft_id').length > 1 || (write && !id)) return reply({ error: 'Choose an event draft.' }, 400)
  let change = {}
  let complete = false
  let editing = false
  let preflight = false
  if (write) {
    const origin = request.headers.get('origin')
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin changes are not allowed.' }, 403)
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'Use JSON.' }, 415)
    const raw = await request.text()
    if (new TextEncoder().encode(raw).length > 8000000) return reply({ error: 'The event draft is too large.' }, 413)
    let input
    try { input = JSON.parse(raw) } catch { return reply({ error: 'Enter the event draft.' }, 400) }
    const state = input?.state
    if (!Number.isSafeInteger(input?.revision) || input.revision < 0 || !state || typeof state !== 'object' || Array.isArray(state)
      || state.id !== id || state.published !== false || typeof state.name !== 'string' || state.name.length > 200
      || !Array.isArray(state.activities)) return reply({ error: 'Enter a valid unpublished event draft.' }, 400)
    change = { p_state: state, p_revision: input.revision }
    if (input.complete !== undefined && typeof input.complete !== 'boolean') return reply({ error: 'Choose whether to book this event.' }, 400)
    complete = input.complete === true
    if (input.editing !== undefined && typeof input.editing !== 'boolean') return reply({ error: 'Choose a valid event action.' }, 400)
    editing = input.editing === true
    if (input.preflight !== undefined && typeof input.preflight !== 'boolean') return reply({ error: 'Choose a valid availability check.' }, 400)
    preflight = input.preflight === true
    if (preflight && !complete) return reply({ error: 'Check the complete event configuration.' }, 400)
    if (editing && !complete) return reply({ error: 'Save the complete event configuration.' }, 400)
    if (complete) {
      try {
        restoreEventDraft({ id: state.id, revision: input.revision + 1, state })
      } catch { return reply({ error: 'Enter a valid event configuration.' }, 400) }
      let setup
      try { setup = await eventCatalogue(access.tenantId) }
      catch { return reply({ error: 'School settings could not be reached. Please try again.' }, 503) }
      try { eventBookingProposal(state, setup) }
      catch (failure) { return reply({ error: failure instanceof Error ? failure.message : 'Review the event configuration.' }, 400) }
    }
  }
  try {
    const { data, error } = await supabaseAdmin.rpc(preflight ? 'check_operational_event_configuration' : editing ? 'update_operational_event_configuration' : complete ? 'book_operational_event_draft' : 'manage_operational_event_draft', {
      p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource,
      ...(id ? { p_id: id } : {}), ...change,
      ...(preflight ? { p_editing: editing } : {}),
    })
    if (!error && data) return reply(data)
    if (error?.code === 'P0002') return reply({ error: 'Event draft unavailable.' }, 404)
    if (error?.code === 'P0003') return reply({ error: 'This draft has changed. Reopen it before saving.' }, 409)
    if (error?.code === '42501') return reply({ error: 'You do not have permission to manage this event draft.' }, 403)
    if (error?.code === '22023') return reply({ error: 'Enter a valid unpublished event draft.' }, 400)
    if (complete && (error?.code === '23P01' || error?.code === '23505')) return reply({ error: 'A selected room is already booked. Choose another room or time.' }, 409)
    if (complete && error?.code === 'P0004') return reply({ error: error.message }, 422)
    if (complete && ['P0001', '23514', '22007', '22008', '22P02'].includes(error?.code ?? '')) return reply({ error: 'Review the event dates, rooms and staff availability.' }, 422)
  } catch { /* Do not expose database or transport details. */ }
  return reply({ error: 'Event drafts could not be reached. Please try again.' }, 503)
}

export const GET = (request: Request) => draft(request, false)
export const POST = (request: Request) => draft(request, true)
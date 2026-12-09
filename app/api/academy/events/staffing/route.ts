import { NextResponse } from 'next/server'
import { uuid } from '@/lib/enrollment/native-enrollment'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authorizeTenantRequest } from '@/lib/tenant-request'

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: {
  'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization',
} })

async function staffing(request: Request, write: boolean) {
  if (process.env.ENABLE_OPERATIONAL_EVENTS !== 'true') return reply({ error: 'Events are not enabled.' }, 404)
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.schedulingManage, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  if (!access.context) return reply({ error: 'A staff account is required.' }, 403)
  const params = new URL(request.url).searchParams
  const id = params.get('event_id')
  if (!uuid(id) || params.getAll('event_id').length !== 1) return reply({ error: 'Choose an event.' }, 400)
  let change = {}
  if (write) {
    const origin = request.headers.get('origin')
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin changes are not allowed.' }, 403)
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'Use JSON.' }, 415)
    const input = await request.json().catch(() => null)
    if (!uuid(input?.instructor_id) || !['assign', 'remove'].includes(input?.action) || !Number.isSafeInteger(input?.revision) || input.revision < 0) return reply({ error: 'Choose an instructor and reload the event if needed.' }, 400)
    change = { p_instructor: input.instructor_id, p_action: input.action, p_expected_revision: input.revision }
  }
  try {
    const { data, error } = await supabaseAdmin.rpc('manage_operational_event_staffing', {
      p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource, p_event: id, ...change,
    })
    if (!error && data) return reply(data)
    if (error?.code === 'P0002') return reply({ error: 'Event unavailable.' }, 404)
    if (error?.code === 'P0003') return reply({ error: 'Event staffing has changed. Reopen the event before saving.' }, 409)
    if (error?.code === 'P0004') return reply({ error: 'Choose an active instructor from this school.' }, 422)
    if (error?.code === '42501') return reply({ error: 'You do not have permission to staff this event.' }, 403)
    if (error?.code === 'P0001' && write) return reply({ error: error.message }, 422)
  } catch { /* Keep database and transport failures private. */ }
  return reply({ error: 'Event staffing could not be reached. Please try again.' }, 503)
}

export const GET = (request: Request) => staffing(request, false)
export const POST = (request: Request) => staffing(request, true)
import { NextResponse } from 'next/server'
import { uuid } from '@/lib/enrollment/native-enrollment'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authorizeTenantRequest } from '@/lib/tenant-request'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

async function roster(request: Request, enroll: boolean) {
  if (process.env.ENABLE_OPERATIONAL_EVENTS !== 'true') return reply({ error: 'Events are not enabled.' }, 404)
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.schedulingManage, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  const { context } = access
  if (!context || (context.roleKey !== 'owner' && !context.permissions.has(PERMISSIONS.contactsRead))) {
    return reply({ error: 'Student access is required.' }, 403)
  }

  const params = new URL(request.url).searchParams
  const eventId = params.get('event_id')
  if (params.getAll('event_id').length !== 1 || !uuid(eventId)) return reply({ error: 'Choose an event.' }, 400)

  let studentId: string | null = null
  if (enroll) {
    const body: unknown = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || !('student_id' in body) || !uuid(body.student_id)) {
      return reply({ error: 'Choose an existing student.' }, 400)
    }
    studentId = body.student_id
  }

  try {
    const { data, error } = await supabaseAdmin.rpc('operational_event_roster', {
      p_tenant: access.tenantId, p_actor: context.membershipId, p_auth_source: context.authSource,
      p_event: eventId, p_student: studentId,
    })
    if (error?.code === 'P0002') return reply({ error: 'Event or student unavailable.' }, 404)
    if (error?.code === '23514' && ['This event is full', 'This event is cancelled'].includes(error.message)) {
      return reply({ error: error.message }, 409)
    }
    if (error || !data) throw new Error('Event roster unavailable')
    return reply(data)
  } catch {
    return reply({ error: enroll ? 'The student could not be enrolled. Please try again.' : 'The event roster could not be loaded.' }, 503)
  }
}

export async function GET(request: Request) {
  return roster(request, false)
}

export async function POST(request: Request) {
  return roster(request, true)
}
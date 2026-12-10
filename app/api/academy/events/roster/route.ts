import { NextResponse } from 'next/server'
import { uuid } from '@/lib/enrollment/native-enrollment'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authorizeTenantRequest } from '@/lib/tenant-request'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const participantStatuses = ['prospect', 'interested', 'waitlisted', 'confirmed', 'removed']
const rosterConflicts: Record<string, string> = {
  'This event is full': 'event_full',
  'This event is cancelled': 'event_cancelled',
  'A spot is available': 'spot_available',
}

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
  const query = params.get('q')?.trim()
  if (params.getAll('q').length > 1 || (query !== undefined && (enroll || query.length > 100))) {
    return reply({ error: 'Invalid student search.' }, 400)
  }

  let studentId: string | null = null
  let status = 'confirmed'
  if (enroll) {
    const origin = request.headers.get('origin')
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
      return reply({ error: 'Cross-origin changes are not allowed.' }, 403)
    }
    const body: unknown = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || !('student_id' in body) || !uuid(body.student_id)) {
      return reply({ error: 'Choose an existing student.' }, 400)
    }
    studentId = body.student_id
    if ('status' in body) {
      if (typeof body.status !== 'string' || !participantStatuses.includes(body.status)) {
        return reply({ error: 'Choose a participant status.' }, 400)
      }
      status = body.status === 'prospect' ? 'interested' : body.status
    }
  }

  try {
    const identity = {
      p_tenant: access.tenantId, p_actor: context.membershipId, p_auth_source: context.authSource,
      p_event: eventId,
    }
    const { data, error } = query === undefined
      ? await supabaseAdmin.rpc('operational_event_roster', { ...identity, p_student: studentId, p_status: status })
      : await supabaseAdmin.rpc('search_operational_event_students', { ...identity, p_query: query })
    if (error?.code === 'P0002') return reply({ error: 'Event or student unavailable.' }, 404)
    if (error?.code === '23514' && Object.hasOwn(rosterConflicts, error.message)) {
      return reply({ error: error.message, code: rosterConflicts[error.message] }, 409)
    }
    if (error || !data) throw new Error('Event roster unavailable')
    return reply(query === undefined ? data : { students: data })
  } catch {
    return reply({ error: enroll ? 'The participant could not be saved. Please try again.' : query === undefined ? 'The event roster could not be loaded.' : 'Students could not be searched. Please try again.' }, 503)
  }
}

export async function GET(request: Request) {
  return roster(request, false)
}

export async function POST(request: Request) {
  return roster(request, true)
}
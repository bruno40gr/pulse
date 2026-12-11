import { NextResponse } from 'next/server'
import { uuid } from '@/lib/enrollment/native-enrollment'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { operationalSchoolSettings } from '@/lib/operational-school-settings'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const participantStatuses = ['prospect', 'interested', 'waitlisted', 'confirmed', 'removed', 'awaiting_approval', 'awaiting_payment', 'cancelled']
const rosterConflicts: Record<string, string> = {
  'This event is full': 'event_full',
  'This event is cancelled': 'event_cancelled',
  'A spot is available': 'spot_available',
  'Only confirmed participants can check in': 'attendance_unavailable',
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
  let changes: Record<string, unknown> | null = null
  if (enroll) {
    const origin = request.headers.get('origin')
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
      return reply({ error: 'Cross-origin changes are not allowed.' }, 403)
    }
    const body: unknown = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ error: 'Invalid participant change.' }, 400)
    if ('action' in body && body.action === 'attendance') {
      if (!('student_id' in body) || !uuid(body.student_id)
        || !('session_id' in body) || typeof body.session_id !== 'string' || !body.session_id || body.session_id.length > 200
        || !('date' in body) || typeof body.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)
        || !('status' in body) || !['Present', 'No-show'].includes(String(body.status))) {
        return reply({ error: 'Choose a date, session and attendance outcome.' }, 400)
      }
      changes = { action: 'attendance', student_id: body.student_id, session_id: body.session_id, date: body.date, status: body.status }
    } else if ('action' in body && body.action === 'message') {
      if (!('message' in body) || typeof body.message !== 'string' || body.message.length > 20000
        || !('revision' in body) || !Number.isSafeInteger(body.revision) || Number(body.revision) < 0) {
        return reply({ error: 'Enter a message of up to 20,000 characters.' }, 400)
      }
      changes = { action: 'message', message: body.message, revision: body.revision }
    } else {
      if ('action' in body && body.action !== 'participant') return reply({ error: 'Invalid participant action.' }, 400)
      if (!('student_id' in body) || !uuid(body.student_id)) {
        return reply({ error: 'Choose an existing student.' }, 400)
      }
      studentId = body.student_id
      if ('status' in body) {
        if (typeof body.status !== 'string' || !participantStatuses.includes(body.status)) {
          return reply({ error: 'Choose a participant status.' }, 400)
        }
        status = body.status === 'prospect' ? 'interested' : body.status
      }
      if ('session_id' in body || 'attended' in body) {
        if ('session_id' in body && body.session_id !== null && (typeof body.session_id !== 'string' || !body.session_id.trim() || body.session_id.length > 200)) {
          return reply({ error: 'Choose an event session.' }, 400)
        }
        if ('attended' in body && typeof body.attended !== 'boolean') return reply({ error: 'Choose a valid attendance value.' }, 400)
        changes = { action: 'participant', student_id: studentId,
          ...('status' in body ? { status } : {}), ...('session_id' in body ? { session_id: body.session_id } : {}),
          ...('attended' in body ? { attended: body.attended } : {}) }
      }
    }
  }

  try {
    // Establish reminder context before a write, so a settings failure cannot
    // report a committed participant/attendance change as failed.
    let timezone: string | null = null
    if (query === undefined) {
      const setup = await supabaseAdmin.from('academy_workspaces').select('revision,state').eq('tenant_id', access.tenantId).maybeSingle()
      if (setup.error) throw new Error('School timezone unavailable')
      timezone = operationalSchoolSettings(setup.data?.state ?? null, setup.data?.revision ?? 0).timezone
    }
    const identity = {
      p_tenant: access.tenantId, p_actor: context.membershipId, p_auth_source: context.authSource,
      p_event: eventId,
    }
    const { data, error } = query === undefined
      ? await supabaseAdmin.rpc('manage_operational_event_roster', { ...identity, p_changes: changes ?? (studentId ? { action: 'participant', student_id: studentId, status } : null) })
      : await supabaseAdmin.rpc('search_operational_event_students', { ...identity, p_query: query })
    if (error?.code === 'P0002') return reply({ error: 'Event or student unavailable.' }, 404)
    if (error?.code === '42501') return reply({ error: 'Student access is required.' }, 403)
    if (error?.code === 'P0003') return reply({ error: 'The message draft has changed. Reload it before saving.' }, 409)
    if (['22023', '22007', '22008', '22P02'].includes(error?.code ?? '')) return reply({ error: 'Review the participant change.' }, 400)
    if (error?.code === '23514' && Object.hasOwn(rosterConflicts, error.message)) {
      return reply({ error: error.message, code: rosterConflicts[error.message] }, 409)
    }
    if (error || !data) throw new Error('Event roster unavailable')
    if (query !== undefined) return reply({ students: data })
    return reply({ ...data, timezone })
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
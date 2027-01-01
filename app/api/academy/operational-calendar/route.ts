import { schedulingFinancialPilot } from '@/lib/scheduling-financial-pilot'
import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { SetupRecord } from '@/lib/school-setup-content'
import { schoolLessonStatus, type CalendarOccurrence } from '@/lib/academy/beta-academy-calendar'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const alias = (name: string) => {
  const value = name.trim().toLowerCase()
  if (value.includes('alto')) return 'alto saxophone'
  if (value.includes('kids n keys') || value === 'keys') return 'tiny keys'
  if (value.includes('rock city') || value === 'rock') return 'little rockers'
  if (value.includes('beat')) return 'beat making'
  if (value.startsWith('foundations of ')) return value.slice('foundations of '.length)
  return value
}
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

/** The school's operational calendar, read only, for the dashboard calendar. */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffRead, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })
  const calendarEnabled = process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS === 'true'
  const eventsEnabled = process.env.ENABLE_OPERATIONAL_EVENTS === 'true'
  if (!calendarEnabled && !eventsEnabled) return NextResponse.json({ error: 'Not found.' }, { status: 404, headers })
  const context = access.context
  if (!context) return NextResponse.json({ error: 'A staff account is required.' }, { status: 403, headers })
  try {
    const [{ data, error }, workspace, duties, events] = await Promise.all([
      calendarEnabled ? supabaseAdmin.rpc('read_school_calendar_occurrences', { p_tenant: access.tenantId }) : { data: null, error: null },
      supabaseAdmin.from('academy_workspaces').select('state').eq('tenant_id', access.tenantId).maybeSingle(),
      // Duties come from their own writer, so they are merged in read-only rather than copied into the
      // calendar's editable bookings. One source of truth per duty.
      calendarEnabled ? supabaseAdmin.rpc('operational_admin_gateway', { p_tenant: access.tenantId, p_actor: context.membershipId, p_auth_source: context.authSource, p_action: 'read' }) : { data: null },
      eventsEnabled ? supabaseAdmin.rpc('read_operational_event_calendar', { p_tenant: access.tenantId, p_actor: context.membershipId, p_auth_source: context.authSource }) : null,
    ])
    if (error) return NextResponse.json({ error: 'The school calendar could not be read.' }, { status: 503, headers })
    const services: SetupRecord[] = workspace.data?.state?.setup?.services || []
    const rows = Array.isArray(data) ? data : []
    const canManageMakeups = calendarEnabled && process.env.ENABLE_PRIVATE_MAKEUPS === 'true' &&
      (context.roleKey === 'owner' || (context.roleKey === 'admin' && context.permissions.has('calendar.correct')))
    const replacements = new Set<string>()
    if (canManageMakeups) {
      const { data: links, error: linkError } = await supabaseAdmin.from('makeup_credits')
        .select('booked_occurrence_id').eq('tenant_id', access.tenantId).in('status', ['booked', 'used'])
      if (linkError) return NextResponse.json({ error: 'Could not verify makeup bookings.' }, { status: 503, headers })
      for (const link of links ?? []) if (link.booked_occurrence_id) replacements.add(link.booked_occurrence_id)
    }
    const occurrences: CalendarOccurrence[] = rows.map((row: Record<string, unknown>) => {
      const wall = String(row.wall_start || '')
      const serviceId = services.find(service => alias(service.values.name) === alias(String(row.instrument || '')))?.id
      const start = wall.slice(11, 16)
      const duration = Number(row.duration_minutes) || 0
      const studentNames = Array.isArray(row.student_names)
        ? row.student_names.map(String).filter(Boolean)
        : row.student_name ? [String(row.student_name)] : []
      const studentIds = Array.isArray(row.student_person_ids)
        ? row.student_person_ids.map(String).filter(Boolean)
        : row.student_person_id ? [String(row.student_person_id)] : []
      return {
        id: String(row.id),
        kind: 'lesson',
        // The calendar shows the day the lesson actually happens. original_date is where the
        // series put it, so quoting that drew a moved lesson on its old day with a new time.
        date: wall.slice(0, 10) || String(row.date || ''),
        start,
        end: clock(Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + duration),
        privateMakeup: replacements.has(String(row.id)),
        title: String(row.instrument || 'Lesson') + (replacements.has(String(row.id)) ? ' · Makeup' : ''),
        program: String(row.instrument || 'Lesson'),
        serviceType: String(row.service_type || 'private'),
        serviceId,
        teacherId: row.teacher_person_id ? String(row.teacher_person_id) : undefined,
        teacherName: String(row.teacher_name || ''),
        room: String(row.room || ''),
        roomId: row.room_id ? String(row.room_id) : undefined,
        locationId: row.location_id ? String(row.location_id) : undefined,
        studentIds,
        studentNames,
        enrollmentId: row.enrollment_id ? String(row.enrollment_id) : undefined,
        seriesId: row.series_id ? String(row.series_id) : undefined,
        rescheduled: Boolean(row.date) && String(row.date) !== wall.slice(0, 10),
        planName: row.plan_name ? String(row.plan_name) : '',
        recurring: Boolean(row.subscription_id),
        seriesRevision: Number.isSafeInteger(Number(row.revision)) ? Number(row.revision) : undefined,
        location: row.location ? String(row.location) : undefined,
        status: schoolLessonStatus(row.status),
        originalDate: String(row.date || wall.slice(0, 10)),
      }
    })
    // A teacher on duty is not free for a lesson, so duties belong on the same calendar. They carry the
    // note the school wrote in Opus ("Admin - Front Desk" and friends).
    const teachers: SetupRecord[] = workspace.data?.state?.setup?.teachers || []
    const dutyRows = Array.isArray(duties.data?.assignments) ? duties.data.assignments : []
    for (const row of dutyRows as Record<string, unknown>[]) {
      const start = String(row.starts_at || '').slice(0, 5)
      if (!/^\d{2}:\d{2}$/.test(start)) continue
      const duration = Number(row.duration_minutes) || 0
      const kind = String(row.responsibility_id || '').includes('front') ? 'front-desk' : 'admin'
      const teacherId = row.person_id ? String(row.person_id) : undefined
      const teacherName = String(teachers.find(teacher => teacher.id === teacherId)?.values?.name || '')
      for (const day of (row.occurrences as { date: string; status: string }[] | undefined) || []) {
        if (day.status === 'cancelled' || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) continue
        occurrences.push({
          id: `${String(row.id)}:${day.date}`,
          kind,
          date: day.date,
          start,
          end: clock(Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + duration),
          title: String(row.responsibility_name || 'Duty'),
          program: String(row.responsibility_name || 'Duty'),
          serviceType: kind,
          teacherId,
          teacherName,
          room: '',
          locationId: row.location_id ? String(row.location_id) : undefined,
          studentIds: [],
          studentNames: [],
          notes: row.notes ? String(row.notes) : undefined,
          status: 'Scheduled',
        })
      }
    }
    const locations: SetupRecord[] = workspace.data?.state?.setup?.locations || []
    const eventsUnavailable = eventsEnabled && (Boolean(events?.error || workspace.error) || !Array.isArray(events?.data))
    if (events && !eventsUnavailable) for (const row of events.data as Record<string, unknown>[]) {
      const start = String(row.starts_at).slice(0, 5)
      const eventId = String(row.event_id)
      const date = String(row.date)
      const locationId = String(row.location_id)
      const roomId = String(row.room_id)
      const place = locations.find(item => item.id === locationId)
      const teacherIds = Array.isArray(row.instructor_ids) ? row.instructor_ids.map(String) : row.instructor_id ? [String(row.instructor_id)] : []
      const teacherNames = Array.isArray(row.instructor_names) ? row.instructor_names.map(String) : row.instructor_name ? [String(row.instructor_name)] : []
      const minimum = Number(row.minimum_staff) || 0
      occurrences.push({ id: `event:${eventId}:${date}`, eventId, kind: 'event', date, start,
        end: clock(Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + Number(row.duration_minutes)),
        title: String(row.name), program: String(row.event_type || 'Event'), serviceType: 'Event', status: 'Scheduled',
        locationId, location: place?.values.name, roomId, room: place?.rooms?.find(item => item.id === roomId)?.name || roomId,
        teacherId: teacherIds[0], teacherIds, teacherNames,
        teacherName: minimum > teacherIds.length ? `Staffing: ${teacherIds.length} of ${minimum} assigned` : teacherNames.join(', ') || 'To be assigned', studentIds: [], studentNames: [],
      })
    }
    const canManageEvents = eventsEnabled && (context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.schedulingManage))
    return NextResponse.json({
      availabilityComplete: calendarEnabled && Array.isArray(data) && !workspace.error && !!workspace.data?.state?.setup &&
        Array.isArray(duties.data?.assignments) && !('error' in duties && duties.error) && eventsEnabled && !eventsUnavailable,
      revision: null, tenant: access.tenantId, occurrences, eventsUnavailable, canManageEvents, canManageMakeups,
      ...(schedulingFinancialPilot(access.tenantId) ? { financialReview: true } : {}),
    }, { headers })
  } catch {
    return NextResponse.json({ error: 'The school calendar could not be read.' }, { status: 503, headers })
  }
}

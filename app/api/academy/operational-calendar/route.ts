import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import type { CalendarOccurrence } from '@/beta-source/lib/beta-academy-calendar'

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
  if (process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true') return NextResponse.json({ error: 'Not found.' }, { status: 404, headers })
  try {
    const [{ data, error }, workspace] = await Promise.all([
      supabaseAdmin.rpc('read_school_calendar_occurrences', { p_tenant: access.tenantId }),
      supabaseAdmin.from('academy_workspaces').select('state').eq('tenant_id', access.tenantId).maybeSingle(),
    ])
    if (error) return NextResponse.json({ error: 'The school calendar could not be read.' }, { status: 503, headers })
    const services: SetupRecord[] = workspace.data?.state?.setup?.services || []
    const rows = Array.isArray(data) ? data : []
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
        title: String(row.instrument || 'Lesson'),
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
        status: String(row.status) === 'confirmed' ? 'Scheduled' : String(row.status || 'Scheduled'),
        originalDate: String(row.date || wall.slice(0, 10)),
      }
    })
    return NextResponse.json({ revision: null, tenant: access.tenantId, occurrences }, { headers })
  } catch {
    return NextResponse.json({ error: 'The school calendar could not be read.' }, { status: 503, headers })
  }
}

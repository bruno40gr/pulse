import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { operationalCalendarUuid } from '@/lib/operational-calendar-correction'
import { validOperationalSeries, type OperationalSeries } from '@/lib/operational-calendar-view'
import { contactSubscriptionSchedule } from '@/lib/contact-subscription-schedule'
import { currentStudentEnrollments } from '@/lib/contact-subscriptions'
import { currentSubscriptionTeacher } from '@/lib/current-subscription-teacher'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

/** Read-only bridge. Owner gate matches the existing correction gateway; the
 * gateway re-verifies source identity/lifecycle. No new enrollment writer here. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  if (access.context?.roleKey !== 'owner') return reply({ error: 'Operational subscription schedules require the account owner.' }, 403)
  if (process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true') return reply({ error: 'Operational calendar is not enabled.' }, 404)
  const query = new URL(request.url).searchParams
  const { id } = await params
  if (!operationalCalendarUuid(id) || query.getAll('tenant').length !== 1 || [...query.keys()].some(k => k !== 'tenant')) return reply({ error: 'Choose one valid student and school.' }, 400)
  try {
    const { data: student, error: studentError } = await supabaseAdmin.from('students').select('id,person_id').eq('tenant_id', access.tenantId).eq('person_id', id).maybeSingle()
    if (studentError) throw new Error('Student read failed')
    if (!student) return reply({ error: 'Student not found in this school.' }, 404)
    const { data: enrollments, error: enrollmentError } = await supabaseAdmin.from('enrollments').select('id,status,custom_fields,plan_name,session_name,instrument,service_type').eq('tenant_id', access.tenantId).eq('student_id', student.id).limit(101)
    if (enrollmentError || !Array.isArray(enrollments) || enrollments.length > 100) throw new Error('Enrollment review required')
    const ids = currentStudentEnrollments(enrollments).map(e => e.id)
    if (!ids.length) return reply({ can_manage: true, schedules: [] })
    const { data: bindings, error: bindingError } = await supabaseAdmin.from('operational_calendar_series').select('id,enrollment_id,student_id').eq('tenant_id', access.tenantId).eq('student_id', student.id).in('enrollment_id', ids).limit(101)
    if (bindingError || !Array.isArray(bindings) || bindings.length > 100 || new Set(bindings.map(b => b.enrollment_id)).size !== bindings.length) throw new Error('Ambiguous schedule bindings')
    const schedules: { enrollmentId: string; series: OperationalSeries }[] = []
    for (const binding of bindings) {
      if (!operationalCalendarUuid(binding.id) || binding.student_id !== student.id || !ids.includes(binding.enrollment_id)) throw new Error('Invalid schedule binding')
      const { data, error } = await supabaseAdmin.rpc('operational_calendar_gateway', { p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource, p_action: 'read', p_series: binding.id })
      if (error || !validOperationalSeries(data) || data.id !== binding.id) throw new Error('Schedule source review required')
      schedules.push({ enrollmentId: binding.enrollment_id, series: data })
    }
    const teacherIds = [...new Set(schedules.flatMap(s => [...s.series.segments.map(v => v.teacher_person_id), ...s.series.occurrences.map(v => v.teacher_person_id)]))]
    const names = new Map<string, string>()
    // Each series is bounded; batch reads to avoid unbounded PostgREST URLs.
    for (let start = 0; start < teacherIds.length; start += 100) {
      const { data, error } = await supabaseAdmin.from('people').select('id,first_name,last_name,custom_fields').eq('tenant_id', access.tenantId).in('id', teacherIds.slice(start, start + 100))
      if (error || !Array.isArray(data)) throw new Error('Teacher read failed')
      for (const teacher of data) { const name = currentSubscriptionTeacher(teacher); if (name) names.set(teacher.id, name) }
    }
    return reply({ can_manage: true, schedules: schedules.map(s => contactSubscriptionSchedule(s.enrollmentId, s.series, names)) })
  } catch { return reply({ error: 'Operational subscription schedules could not be verified. Reload or review the calendar source.' }, 503) }
}
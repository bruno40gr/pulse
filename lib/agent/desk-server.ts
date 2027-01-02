import { supabaseAdmin } from '@/lib/supabase/admin'
import { validAcademyWorkspace } from '@/lib/academy/academy-workspace-storage'
import { GET as readCalendar } from '@/app/api/academy/operational-calendar/route'
import { betaCalendarOccurrences } from '@/lib/academy/beta-academy-calendar'
import { deskAnswer, type DeskState } from './desk'

export async function readDesk(
  request: Request,
  tenant: string,
  question: string,
  tool: string,
  prior?: DeskState,
  analysis?: { member: string; previous: unknown; history: string[] },
) {
  const unavailable = {
    status: 'unavailable',
    question,
    answer: 'I couldn’t verify the school calendar for this question.',
  }
  try {
    const url = new URL('/api/academy/operational-calendar', request.url)
    url.searchParams.set('tenant', tenant)
    const [calendar, workspace] = await Promise.all([
      readCalendar(new Request(url, { headers: request.headers, signal: request.signal })),
      supabaseAdmin.from('academy_workspaces').select('state').eq('tenant_id', tenant).maybeSingle(),
    ])
    const state = workspace.data?.state
    if (!calendar.ok || workspace.error || !validAcademyWorkspace(state) || state.snapshot.data.demoSchool)
      return unavailable
    const data = await calendar.json()
    if (
      data.tenant !== tenant ||
      !data.availabilityComplete ||
      data.eventsUnavailable ||
      !Array.isArray(data.occurrences)
    )
      return unavailable
    if (tool === 'analysis' && analysis) {
      const zone = state.setup.school?.[0]?.values.timezone
      if (!zone) return unavailable
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(new Date())
      const policy = JSON.parse(state.setup.calendarPolicy?.[0]?.values.policy || '{}')
      const { reason } = await import('./reasoning.mjs')
      return await reason({
        question, history: analysis.history, prior: analysis.previous, calendar: data.occurrences, policy, today,
        member: analysis.member, signal: request.signal,
      })
    }
    if (tool === 'attendanceHistory') {
      const { computeAttendanceSignals } = await import('../attendance-signals')
      const { isNonStudentBooking } = await import('../contact-kind')
      const result = await supabaseAdmin.from('enrollments')
        .select('instrument,service_type,plan_name,session_name,lesson_day,lesson_time,custom_fields,students!inner(client_status,people!inner(first_name,last_name,opted_out))',{count:'exact'})
        .eq('tenant_id',tenant).eq('students.tenant_id',tenant).eq('students.people.tenant_id',tenant)
        .eq('students.people.opted_out',false).in('students.client_status',['active','member'])
      if (result.error || !result.data || result.count !== result.data.length) return unavailable
      const lines: string[] = []
      let latest = ''
      for (const row of result.data) {
        if (isNonStudentBooking(row)) continue
        const signals = computeAttendanceSignals(row.custom_fields?.attendance)
        if (!signals.latest_session) continue
        if (signals.latest_session > latest) latest = signals.latest_session
        if (signals.consecutive_missed < 2) continue
        const student = Array.isArray(row.students) ? row.students[0] : row.students
        const person = Array.isArray(student?.people) ? student.people[0] : student?.people
        if (!person) return unavailable
        lines.push([person.first_name,person.last_name].filter(Boolean).join(' ') + ' · ' + (row.instrument || 'Lesson') + ' · ' + signals.consecutive_missed + ' no-shows through ' + signals.latest_session)
      }
      if (!latest) return { ...unavailable, answer:'No attendance history is available for current members.' }
      return {status:'answered',question,answer:['Insights · Enrollment history through ' + latest,
        lines.length + ' enrollments end with at least two consecutive no-shows.',...lines.sort(),
        'Check recent attendance and prior outreach before contacting families.'].join('\n')}
    }
    return await deskAnswer(question, tool, prior, data.occurrences, state.setup, {
      bookings: (dates) => betaCalendarOccurrences(state.snapshot.data, [], [], dates),
      async members(ids) {
        if (!ids.length) return []
        if (ids.length > 100) throw Error('Roster too large')
        const result = await supabaseAdmin
          .from('band_memberships')
          .select('person_id', { count: 'exact' })
          .eq('tenant_id', tenant)
          .in('person_id', ids)
        if (result.error || result.count !== result.data?.length) throw Error('Incomplete membership data')
        return result.data.map((m) => String(m.person_id))
      },
      async marks(ids) {
        if (!ids.length) return []
        if (ids.length > 100) throw Error('Roster too large')
        const result = await supabaseAdmin
          .from('operational_lesson_attendance')
          .select('occurrence_id,student_person_id,status', { count: 'exact' })
          .eq('tenant_id', tenant)
          .in('occurrence_id', ids)
        if (result.error || result.count !== result.data?.length) throw Error('Incomplete attendance records')
        return result.data
      },
    })
  } catch {
    return unavailable
  }
}

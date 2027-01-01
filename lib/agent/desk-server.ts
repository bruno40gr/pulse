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

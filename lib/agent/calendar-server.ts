import { supabaseAdmin } from '@/lib/supabase/admin'
import { validAcademyWorkspace } from '@/lib/academy/academy-workspace-storage'
import { GET as readSchool } from '@/app/api/academy/enrollments/route'
import { GET as readCalendar } from '@/app/api/academy/operational-calendar/route'
import { availabilityAnswer, type SlotContext } from './availability'

export async function checkCalendar(request: Request, tenant: string, question: string, previous?: SlotContext) {
  const unavailable = { status: 'unavailable', question, answer: 'I couldn’t verify the full schedule. Check Calendar before offering a time.' }
  if (process.env.ENABLE_OPERATIONAL_EVENTS !== 'true') return unavailable
  try {
    const get = (path: string) => {
      const url = new URL('/api/academy/' + path, request.url)
      url.searchParams.set('tenant', tenant)
      return new Request(url, { headers: request.headers, signal: request.signal })
    }
    const [school, calendar, workspace] = await Promise.all([
      readSchool(get('enrollments')), readCalendar(get('operational-calendar')),
      supabaseAdmin.from('academy_workspaces').select('state').eq('tenant_id', tenant).maybeSingle(),
    ])
    const state = workspace.data?.state
    if (workspace.error || !validAcademyWorkspace(state) || state.snapshot.data.demoSchool) return unavailable
    if (!school.ok || !calendar.ok) return unavailable
    const data = await calendar.json()
    if (data.tenant !== tenant || data.eventsUnavailable || !data.availabilityComplete) return unavailable
    return availabilityAnswer(await school.json(), data.occurrences, state, question, previous)
  } catch {
    return unavailable
  }
}

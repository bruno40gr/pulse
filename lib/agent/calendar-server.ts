import { supabaseAdmin } from '@/lib/supabase/admin'
import { validAcademyWorkspace } from '@/lib/academy/academy-workspace-storage'
import { GET as readSchool } from '@/app/api/academy/enrollments/route'
import { GET as readCalendar } from '@/app/api/academy/operational-calendar/route'
import { POST as makeupLookup } from '@/app/api/academy/operational-calendar/makeups/route'
import { rosterAnswer } from './roster'
import { studentLesson } from './student-lesson'
import { availabilityAnswer, type SlotContext } from './availability'

export async function checkCalendar(request: Request, tenant: string, question: string, previous?: SlotContext, student = false, roster?: { day?: unknown }, inquiryMode = false, handoff = false) {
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
    if (inquiryMode) {
      const { inquiry } = await import("./inquiry")
      return inquiry(await school.json(), data.occurrences, state, question, previous as unknown as Parameters<typeof inquiry>[4])
    }
    if (roster) return rosterAnswer(await school.json(), data.occurrences, question, roster.day)
    if (student) {
      if (!data.canManageMakeups) return { ...unavailable, answer: 'I couldn’t verify whether this is a regular lesson or a makeup. Check the original lesson in Calendar.' }
      return await studentLesson(await school.json(), data.occurrences, state, question, previous, async input => {
        const lookup = get('operational-calendar/makeups')
        const headers = new Headers(lookup.headers)
        headers.set('content-type', 'application/json')
        headers.delete('content-length')
        const response = await makeupLookup(new Request(lookup.url, {
          method: 'POST', headers, signal: request.signal, body: JSON.stringify({ view: 'staff', ...input }),
        }))
        if (!response.ok) throw new Error('Credit lookup unavailable')
        return response.json()
      }, new Date(), handoff)
    }
    return availabilityAnswer(await school.json(), data.occurrences, state, question, previous)
  } catch {
    return unavailable
  }
}

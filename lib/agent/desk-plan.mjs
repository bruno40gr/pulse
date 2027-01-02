import { structuredCompletion } from './openai-server.mjs'

// The only model output is a tool name. Dates, filters, permissions and answers stay local.
export const intents = [
  'players',
  'rehearsals',
  'peak',
  'closing',
  'reduction',
  'students',
  'first',
  'last',
  'teachers',
  'rooms',
  'cancelled',
  'absent',
  'trials',
  'cover',
  'hours',
  'waitlist',
  'same',
  'clarify',
]
export const words = new Set(
  (
    'how many much do does did have has are any is was were our we us academy school students student kids children families family people ' +
    'what whats s who when which can could would will i im m asking you tell show check me please see get give need needs ' +
    'about then and the this a an there their for of from with in on to at by out just only they them ' +
    'count roster attendance headcount number total scheduled expected coming come arriving booked attending groups group classes class private ' +
    'lesson lessons start starts finish finishes ends end first last earliest latest time teachers teacher instructor instructors teaching working ' +
    'room rooms empty free available unused vacant open opens close closes closing opening hours closed ' +
    'cancelled canceled cancellations cancels cancelled missed absent absence absences miss no shows marked unmarked ' +
    'trial trials introductory intro week substitute substitutes sub subs cover coverage replacement waitlist waitlisted waiting list ' +
    'today yesterday tomorrow same day monday tuesday wednesday thursday friday saturday sunday next ' +
    'piano voice guitar drums violin flute cello bass ukulele saxophone clarinet trumpet ' +
    'band be that players player could ready join find potential candidates rehearsals rehearsal busiest day performance closing ' +
    'reduce reducing cut admin percent throughout without making gaps schedules schedule teacher saving save hours desk front ' +
    'one am pm date clock here duty duties onsite through arrive arrivals rostered busy unoccupied look like running starting begins begin ending doors'
  ).split(' '),
)
const windows = new Map()
export function reserve(member) {
  const now = Date.now()
  for (const [id, entry] of windows) if (entry.until <= now) windows.delete(id)
  if (!windows.has(member)) {
    if (windows.size >= 500) return false
    windows.set(member, { until: now + 60000, count: 0 })
  }
  return ++windows.get(member).count <= 30
}

export function deskPrompt(q, prior) {
  const normalized = q
    .toLowerCase()
    .replace(/^ind me /, 'find me ')
    .replace(/\bpalayers\b/g, 'players')
    .replace(/\bbusiests\b/g, 'busiest')
    .replace(/\bthroguhout\b/g, 'throughout')
    .replace(/\b20%/g, 'percent')
    .replace(/\bstudnets\b/g, 'students')
    .replace(/\b\d{4}-\d\d-\d\d\b/g, 'date')
    .replace(/\b\d{1,2}(:\d\d)?\s*(am|pm)\b/g, 'clock')
    .replace(/\b((?:mon|tues|wednes|thurs|fri|satur|sun)day)\s+\d{1,2}(?:st|nd|rd|th)?\b/g, '$1')
    .replace(/\bat\s+\d{1,2}\b/g, 'at clock')
    .replace(/[?.,!'’\s]+/g, ' ')
    .trim()
  if (!normalized || normalized.length > 180 || !normalized.split(' ').every((word) => words.has(word)))
    return null
  const previous = intents.includes(prior) ? prior : null
  return {
    model: 'gpt-4.1-mini',
    temperature: 0,
    maxOutputTokens: 22,
    system:
      'Choose one music school read tool. players is band candidate search. rehearsals counts band sessions. peak finds busiest room day. closing identifies staff closing up. reduction estimates admin hours savings. students counts scheduled people incl groups or instrument filters. first and last are lesson times. teachers lists instructors teaching. rooms checks vacant rooms. cancelled counts cancelled lessons. absent checks recorded missed lessons. trials looks up trial lessons. cover checks substitute needs. hours means school opening or closing time. waitlist counts waiting families. same repeats previous tool for date or time follow ups. clarify for unsupported or multiple requests.',
    messages: [{ role: 'user', content: JSON.stringify({ previous, question: normalized }) }],
    schema: {
      name: 'desk',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['tool'],
        properties: { tool: { type: 'string', enum: intents } },
      },
    },
  }
}

// A coverage question must never fall through to payroll, nor a cancelled lesson to tuition.
export function deskHint(q, previous) {
  const s = q.toLowerCase()
  if (
    /\b(?:tuition|subscription|payroll|payments?|fees?|revenue|makeups?|credits?|reschedule|move|enrolled|withdrawals?|refund|book|send|charge|cancel|delete|update)\b/.test(
      s,
    )
  )
    return null
  if (/\bbass\b.*\bband\b/.test(s)) return 'players'
  if (/\brehearsals?\b/.test(s)) return 'rehearsals'
  if (s.includes('performance room') && /\bbusiests?\b/.test(s)) return 'peak'
  if (/\bwho\b.*\b(?:closes|closing)\b/.test(s)) return 'closing'
  if (/\badmin hours\b/.test(s)) return 'reduction'
  if (/\b(?:waitlist(?:ed)?|waiting list)\b/.test(s)) return 'waitlist'
  if (/\b(?:substitutes?|subs?|cover|coverage|replacement)\b/.test(s)) return 'cover'
  if (/\b(?:trials?|introductory)\b/.test(s)) return 'trials'
  if (/\b(?:missed|absent|absences?|no.shows?|unmarked)\b/.test(s)) return 'absent'
  if (/\b(?:cancelled|canceled|cancellations?|cancels)\b/.test(s)) return 'cancelled'
  if (/\brooms?\b/.test(s)) return 'rooms'
  if (
    /\b(?:closes?|opens?|opening|closing|school hours)\b/.test(s) &&
    !/\b(?:slots?|available|teacher|piano)\b/.test(s)
  )
    return 'hours'
  if (/\b(?:first|earliest)\b/.test(s)) return 'first'
  if (/\b(?:last|latest)\b/.test(s) && /\b(?:lessons?|class|one)\b/.test(s)) return 'last'
  if (/\b(?:who|which)\b.*\b(?:teaching|teachers?|instructors?)\b/.test(s)) return 'teachers'
  if (/\b(?:students?|studnets|kids|headcount|roster|groups?|people|children)\b/.test(s)) return 'students'
  if (/^attendance[?.!]*$/i.test(q) && previous === 'students') return 'same'
  if (
    previous &&
    /^(?:and |what about |how about |at |on |just |only )*(?:today|tomorrow|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d{4}-\d\d-\d\d|\d{1,2}(:\d\d)?\s*(?:am|pm)|piano|guitar|voice|private|attendance)\b/i.test(
      q,
    )
  )
    return 'same'
  return null
}

export async function deskPlan(q, prior, member, signal, complete = structuredCompletion) {
  const previous = intents.includes(prior) && prior !== 'same' && prior !== 'clarify' ? prior : null
  if (/^(?:who (?:has |has had )?(?:missed (?:two|2) (?:consecutive )?lessons(?: in a row)?|has repeated absences)|(?:show |show me )?(?:repeated absences|attendance insights|consecutive no.shows))[?.!]*$/i.test(q))
    return { tool: 'attendanceHistory', via: 'local' }
  if (/^(?:who needs my attention|which teachers (?:have unmarked attendance|haven.t (?:taken|marked) attendance)|(?:show |show me )?(?:attendance exceptions|unmarked attendance))(?: today| yesterday)?[?.!]*$/i.test(q) ||
      (previous === 'absent' && /^(?:which teachers|who should i follow up with|who needs a reminder|draft a reminder|who was absent)[?.!]*$/i.test(q)))
    return { tool: 'absent', via: 'local' }
  const hint = deskHint(q, previous)
  const input = deskPrompt(q, previous)
  if (!input) return hint ? { tool: 'clarify', via: 'blocked' } : null
  // Explicit questions about a time or a person need no probabilistic choice.
  if (!/\b(?:and|or)\b/i.test(q)) {
    if (hint === 'hours' && /\b(?:what time|when)\b.*\b(?:closes?|opens?|closing|opening)\b/i.test(q))
      return { tool: 'hours', via: 'local' }
    if (hint === 'closing' && /\bwho\b.*\b(?:closing|closes)\b/i.test(q))
      return { tool: 'closing', via: 'local' }
  }
  if (
    !hint &&
    /\b(available|availability|slots?|openings?|attendance|pay|payroll|income|teaching hours)\b/i.test(q)
  )
    return null
  if (!hint && !previous && !/\b(?:when|which|who|what|many)\b/i.test(q)) return null
  let tool = hint
  let via = 'local'
  if (reserve(member)) {
    try {
      const plan = JSON.parse(await complete(input, signal))
      if (plan && Object.keys(plan).length === 1 && intents.includes(plan.tool)) {
        via = 'model'
        tool = plan.tool
        if (hint && hint !== 'same' && hint !== tool && tool !== 'clarify') tool = 'clarify'
      }
    } catch {
      /* Keep a limited local lookup when the provider is unreachable. */
    }
  }
  if (hint === 'same') tool = previous
  else if (tool === 'same') tool = hint || previous
  return { tool: tool || 'clarify', via }
}

// Preserve specialized workflows with their own permissions and evidence.
// All other lesson analytics go to the planner before the single-tool desk.
export function shouldAnalyzeLessons(q, analysis, schedule) {
  if (q.length > 400 || /\b(?:available|availability|inquir\w*|openings?|slots?|free|empty|vacant|waitlist|trials?|cover|absen\w*|missed|unmarked|attendance|no.shows?|rehearsal\w*|closing|closes?|opens?|admin|performance room|band|first lesson|last lesson|earliest|latest|staff hours|prices?|pricing|cost|interested|beginner|looking|inquiry|options|draft|reply|tuition|balance|payments?|payroll|pay|income|revenue|invoices?|fees?|credits?|makeups?|enroll\w*|reschedule|move|book|send|charge|cancel|delete|update|confirm|proceed|go ahead)\b/i.test(q)) return false
  if (schedule?.kind === 'inquiry' && /\b(?:weekly|earlier|later|shared|private|minutes?|instead|different)\b/i.test(q)) return false
  if (Array.isArray(analysis) && analysis.length > 0) return true
  // A clean lesson question starts in analysis. Existing desk threads retain
  // their context for short replies ("and Friday?", "in groups?").
  const lessons = /\b(?:lessons?|classes|instructors?|teach(?:ers?|ing|es)?|tutors?|sessions?|workloads?|educators?|cancellations?|programs?)\b/i
  if (lessons.test(q) && !/\b(?:when|what time|start|ends?|doors?|begin|finish|last one|who is teaching|who teach(?:es)?|my attention|reminder|follow up)\b/i.test(q) &&
    !schedule?.source && schedule?.kind !== 'inquiry' && !(schedule?.kind === 'desk' && /^(and|what about|how about) /i.test(q))) return true
  const analytical = /\b(?:most|more|less|least|fewest|busiest\w*|quietest|heaviest|lightest|highest|lowest|workloads?|rank\w*|top|bottom|compar\w*|versus|vs|by|per|breakdown|break down|teaching (?:time|hours|minutes)|how (?:long|much time)|how many (?:lessons?|classes|teachers?)|lesson counts?|total lessons?)\b/i.test(q)
  return analytical && /\b(?:students?|studnets|kids|people|instruments?|rooms?|school|calendar|days?|schedules?|who|formats?|bookings?|load|hours?|teachers?|instructors?|lessons?|classes|programs?)\b/i.test(q)
}

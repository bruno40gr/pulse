import { isIsoDay, schoolLocalToday } from '../reporting-contract'
import type { CalendarOccurrence } from '../academy/beta-academy-calendar'
import type { AcademyWorkspaceState } from '../academy/academy-workspace-storage'
import type { TeacherTimeOff } from '../school-setup-content'

export type DeskState = { kind: 'desk'; tool: string; day: string; filter?: string }
type Mark = { occurrence_id: string; student_person_id: string; status: string }
export type DeskReads = {
  marks: (ids: string[]) => Promise<Mark[]>
  members: (ids: string[]) => Promise<string[]>
  bookings: (dates: string[]) => CalendarOccurrence[]
}
const dow = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
const index = (day: string) => (new Date(day).getUTCDay() + 6) % 7
const show = (day: string) =>
  new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' })
const time = (s: string) => (Number(s.slice(0, 2)) % 12 || 12) + s.slice(2, 5) + (s < '12:00' ? ' AM' : ' PM')
const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))
const span = (n: number) =>
  [n >= 60 ? Math.floor(n / 60) + 'h' : '', n % 60 ? (n % 60) + 'm' : ''].filter(Boolean).join(' ') || '0m'
const list = (items: string[]) => new Intl.ListFormat('en').format([...new Set(items)])
const instruments = [
  'piano',
  'voice',
  'guitar',
  'drums',
  'violin',
  'flute',
  'cello',
  'bass',
  'ukulele',
  'saxophone',
  'clarinet',
  'trumpet',
]

export async function deskAnswer(
  question: string,
  tool: string,
  prior: Partial<DeskState> | undefined,
  calendar: CalendarOccurrence[],
  setup: AcademyWorkspaceState['setup'],
  read: DeskReads,
  now = new Date(),
) {
  const ask = (answer: string) => ({ status: 'clarify', question, answer })
  const missing = (answer: string) => ({ status: 'unavailable', question, answer })
  if (tool === 'clarify')
    return ask('Which calendar detail should I check? Try one date and a lesson, room or duty.')
  if (tool === 'waitlist')
    return missing('I can’t verify a school-wide family waitlist. Event waitlists count participants separately.')
  if (tool === 'trials') return missing('I can’t identify trial bookings reliably from the lesson calendar.')
  const zone = setup.school?.[0]?.values.timezone
  if (!zone) return missing('The school time zone is missing.')
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
  } catch {
    return missing('I couldn’t verify the school time zone.')
  }
  const today = schoolLocalToday(now, zone)
  const q = question.toLowerCase()
  const week = ['players', 'rehearsals', 'peak', 'reduction'].includes(tool)
  const days = q.match(/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/g) ?? []
  const dates = q.match(/\b(?:today|tomorrow|yesterday|\d{4}-\d\d-\d\d)\b/g) ?? []
  const weekday = dow.indexOf(days[0] ?? '')
  const date = dates[0]
  const explicit =
    date === 'tomorrow'
      ? shift(today, 1)
      : date === 'yesterday'
        ? shift(today, -1)
        : date === 'today'
          ? today
          : date
  const saved = prior?.kind === 'desk' && isIsoDay(prior.day) ? prior.day : undefined
  const day = explicit || (weekday >= 0 ? shift(today, (weekday - index(today) + 7) % 7) : week ? today : tool === 'absent' ? (prior?.tool === 'absent' ? saved : undefined) || today : saved)
  const number = q.match(/(?:mon|tues|wednes|thurs|fri|satur|sun)day\s+(\d{1,2})\b/)
  if (
    !isIsoDay(day) ||
    days.length > 1 ||
    dates.length > 1 ||
    /\bnext\b|\blast week\b/.test(q) ||
    (weekday >= 0 && index(day) !== weekday) ||
    (number && Number(number[1]) !== Number(day.slice(-2))) ||
    (week && (days.length || dates.length)) ||
    (!week && /\bweek\b/.test(q))
  )
    return ask(week ? 'Should I use the current Monday through Sunday?' : 'Which date should I check?')
  const first = week ? shift(day, -index(day)) : day
  const last = week ? shift(first, 6) : day
  const policy = JSON.parse(setup.calendarPolicy?.[0]?.values.policy || '{}')
  if (
    !isIsoDay(policy.commitments_reviewed_from) ||
    !isIsoDay(policy.commitments_reviewed_through) ||
    first < policy.commitments_reviewed_from ||
    last > policy.commitments_reviewed_through
  )
    return missing('That date is outside the verified calendar.')
  const label = week ? show(first) + ' through ' + show(last) : show(day)
  const rows = calendar.filter((o) => o.date >= first && o.date <= last)
  const lessons = rows.filter((o) => o.kind === 'lesson')
  if (lessons.some((o) => !['Scheduled', 'Cancelled'].includes(o.status)))
    return missing('Lesson statuses are incomplete.')
  const scheduled = lessons.filter((o) => o.status === 'Scheduled')
  const schedule: DeskState = { kind: 'desk', tool, day }
  const reply = (answer: string) => ({ status: 'answered', question, answer, schedule })
  const requested = [...instruments, 'group', 'private'].filter((i) => new RegExp('\\b' + i + 's?\\b').test(q))
  if (requested.length > 1 || (requested.length && tool !== 'students' && tool !== 'players'))
    return ask('I can filter student counts by one instrument or lesson format.')
  if (tool !== 'rooms' && /\b\d{1,2}(:\d\d)?\s*(am|pm)\b|\bat \d/.test(q))
    return ask('I can check a time for a room, or a full day for lessons.')
  if (tool === 'students' || tool === 'players') {
    if (tool === 'players' && !/\bbass\b/.test(q)) return ask('Which bass students should I check?')
    const filter =
      tool === 'players'
        ? 'bass'
        : requested[0] ||
          (prior?.tool === 'students' && !/\b(?:all|students|studnets|total|kids)\b/.test(q)
            ? prior.filter
            : undefined)
    if (filter && ![...instruments, 'group', 'private'].includes(filter))
      return ask('Which lesson type should I count?')
    if (filter) schedule.filter = filter
    const selected = scheduled.filter(
      (o) => !filter || o.serviceType === filter || o.program.toLowerCase() === filter,
    )
    if (
      selected.some(
        (o) =>
          !o.studentIds.length ||
          o.studentNames.length > o.studentIds.length ||
          o.studentIds.some((id) => !id || id === 'null'),
      )
    )
      return missing('Some lessons are missing their roster.')
    const people = new Map(selected.flatMap((o) => o.studentIds.map((id, i) => [id, o.studentNames[i]] as const)))
    if (tool === 'players') {
      const members = new Set(await read.members([...people.keys()]))
      const names = [...people].filter(([id]) => !members.has(id)).map(([, name]) => name)
      if (names.some((n) => !n)) return missing('A bass roster is incomplete.')
      return reply(
        label +
          ' · ' +
          (names.length
            ? names.join(', ') +
              (names.length === 1 ? ' has' : ' have') +
              ' bass lessons and no recorded band membership. Ask their teachers about timing and playing with others.'
            : 'No bass students without a recorded band membership.'),
      )
    }
    const type =
      filter === 'group'
        ? ' in group classes'
        : filter === 'private'
          ? ' in private lessons'
          : filter
            ? ' for ' + filter
            : ''
    return reply(
      people.size +
        ' ' +
        (people.size === 1 ? 'student is' : 'students are') +
        ' scheduled' +
        type +
        ' on ' +
        label +
        ' across ' +
        selected.length +
        ' ' +
        (selected.length === 1 ? 'lesson.' : 'lessons.'),
    )
  }
  if (tool === 'cancelled') {
    const n = lessons.filter((o) => o.status === 'Cancelled').length
    return reply(label + ' · ' + n + ' cancelled ' + (n === 1 ? 'lesson.' : 'lessons.'))
  }
  if (tool === 'first' || tool === 'last') {
    const sorted = scheduled.map((o) => (tool === 'first' ? o.start : o.end)).sort()
    if (!sorted.length) return reply('No lessons scheduled for ' + label + '.')
    return reply(
      label +
        ' · ' +
        (tool === 'first'
          ? 'First lesson starts at ' + time(sorted[0])
          : 'Last lesson ends at ' + time(sorted[sorted.length - 1])) +
        '.',
    )
  }
  if (tool === 'teachers' || tool === 'closing' || tool === 'cover') {
    let items = scheduled
    if (tool === 'closing')
      items = rows.filter(
        (o) =>
          ['admin', 'front-desk'].includes(o.kind) &&
          o.status === 'Scheduled' &&
          /^closing$/i.test(o.title.trim()),
      )
    if (items.some((o) => !o.teacherId || !o.teacherName)) return missing('An assignment is missing its teacher.')
    if (tool === 'cover') {
      items = items.filter((o) => {
        const teacher = setup.teachers.find((t) => t.id === o.teacherId)
        if (!teacher) throw Error('Missing staff availability')
        const leave: TeacherTimeOff[] = JSON.parse(teacher.values.timeOff || '[]')
        return leave.some(
          (l) =>
            l.start <= day && l.end >= day && (l.allDay || (l.from < minutes(o.end) && l.to > minutes(o.start))),
        )
      })
      if (!items.length) return reply(label + ' · No scheduled lessons overlap recorded teacher time off.')
    }
    if (!items.length)
      return reply(label + (tool === 'closing' ? ' · No closing duty assigned.' : ' · No lessons scheduled.'))
    return reply(
      label +
        ' · ' +
        (tool === 'closing' ? 'Closing duty' : tool === 'cover' ? 'Time off overlaps lessons for' : 'Teaching') +
        ' · ' +
        list(items.map((o) => o.teacherName)) +
        '.',
    )
  }
  if (tool === 'absent') {
    const clock = new Intl.DateTimeFormat('en-GB', {timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now)
    if (day > today) return reply(label + ' · Attendance is available after lessons end.')
    const ended = scheduled.filter(o => day < today || o.end <= clock)
    if (!ended.length) return reply(label + (scheduled.length ? ' · No lessons have ended yet.' : ' · No lessons scheduled.'))
    const marks = await read.marks(ended.map(o => o.id))
    const teachers = new Map<string,{name:string; count:number}>()
    const absent: string[] = []
    let excused = 0, missingLessons = 0, missingEntries = 0
    for (const o of ended) {
      if (!o.studentIds.length) return missing('A lesson roster is incomplete.')
      let unmarked = false
      for (const [i,id] of o.studentIds.entries()) {
        const mark = marks.find(m => m.occurrence_id === o.id && m.student_person_id === id)
        if (mark?.status === 'No-show') absent.push(o.studentNames[i] || 'Unnamed student')
        else if (mark?.status === 'Excused absence') excused++
        else if (mark?.status !== 'Present') { unmarked = true; missingEntries++ }
      }
      if (unmarked) {
        missingLessons++
        const key = o.teacherId || o.teacherName || 'unassigned'
        const teacher = teachers.get(key) ?? {name:o.teacherName || 'Unassigned',count:0}
        teacher.count++
        teachers.set(key,teacher)
      }
    }
    const lines = [label + ' · Attendance']
    if (missingLessons) {
      lines.push(missingEntries + (missingEntries === 1 ? ' unmarked entry across ' : ' unmarked entries across ') + missingLessons + (missingLessons === 1 ? ' lesson.' : ' lessons.'))
      lines.push('Check with ' + [...teachers.values()].sort((a,b)=>b.count-a.count).map(t=>t.name+' ('+t.count+')').join(', ') + '.')
      if (/draft a reminder/.test(q)) lines.push('Draft reminder — Please finish marking attendance for ' + label + ' so we can follow up with families. Thank you!')
    } else lines.push('Attendance is complete for all finished lessons.')
    if (absent.length) lines.push('Recorded no-shows include ' + list(absent) + '. Review previous outreach before contacting families.')
    else if (missingEntries) lines.push('No confirmed no-shows so far.')
    else lines.push('No recorded no-shows.')
    if (excused) lines.push('Excused absences · ' + excused)
    return reply(lines.join('\n'))
  }
  const active = rows.filter((o) => o.status === 'Scheduled')
  if (tool === 'reduction') {
    if (!/\b20%/.test(q)) return ask('I can check a 20% reduction against this week’s coverage.')
    const occupied = new Set<string>()
    let total = 0
    for (const o of active.filter((x) => ['admin', 'front-desk'].includes(x.kind))) {
      for (let m = minutes(o.start); m < minutes(o.end); m++) {
        occupied.add(JSON.stringify([o.date, o.locationId, o.title, m]))
        total++
      }
    }
    const overlap = total - occupied.size
    if (!total) return missing('No admin duty hours to assess this week.')
    return reply(
      label +
        ' · ' +
        span(total) +
        ' scheduled. A 20% cut needs ' +
        span(Math.ceil(total / 5)) +
        '. At most ' +
        span(overlap) +
        ' overlaps within the same duty and location. ' +
        (overlap < total / 5
          ? 'That cut would leave coverage gaps.'
          : 'Teacher gaps and required staffing still need review.'),
    )
  }
  if (tool === 'rehearsals') {
    const n = scheduled.filter((o) => o.program.toLowerCase() === 'band').length
    return reply(
      label +
        ' · ' +
        n +
        ' Band ' +
        (n === 1 ? 'lesson' : 'lessons') +
        ' on Calendar. I can’t verify a complete rehearsal count from band schedules.',
    )
  }
  if (tool === 'peak') {
    if (!q.includes('performance room')) return ask('I can check the Performance Room this week.')
    const used = new Map<string, Set<number>>()
    for (const o of scheduled.filter((o) => o.room === 'Performance Room')) {
      const set = used.get(o.date) || new Set<number>()
      for (let n = minutes(o.start); n < minutes(o.end); n++) set.add(n)
      used.set(o.date, set)
    }
    const max = Math.max(...Array.from(used.values(), (s) => s.size))
    if (!used.size) return missing('No Performance Room lessons found this week.')
    return reply(
      'Most Performance Room lesson time this week · ' +
        list([...used].filter(([, s]) => s.size === max).map(([d]) => show(d))) +
        ' · ' +
        span(max) +
        '.',
    )
  }
  if (tool !== 'rooms' && tool !== 'hours') return ask('Which part of the schedule should I check?')
  const locations = setup.locations
  if (locations.length !== 1 || !locations[0].values.hours)
    return missing('I couldn’t verify hours for a single location.')
  const hours: { day: number; open: string; close: string }[] = JSON.parse(locations[0].values.hours)
  const windows = hours.filter((w) => w.day === index(day))
  if (!windows.length) return reply(label + ' · No regular opening hours listed.')
  if (tool === 'hours')
    return reply(
      label + ' · Regular hours are ' + windows.map((w) => time(w.open) + ' to ' + time(w.close)).join(', ') + '.',
    )
  const bare = q.match(/\bat (\d{1,2})\s*[?.!]*$/)
  if (bare && +bare[1] > 0 && +bare[1] <= 12) {
    const hour = (+bare[1] % 12) * 60
    const possible = [hour, hour + 720].filter((m) =>
      windows.some((w) => minutes(w.open) <= m && m < minutes(w.close)),
    )
    if (!possible.length)
      return reply(
        label +
          ' · Regular hours are ' +
          windows.map((w) => time(w.open) + ' to ' + time(w.close)).join(', ') +
          '. Both ' +
          bare[1] +
          ' AM and ' +
          bare[1] +
          ' PM fall outside those hours.',
      )
  }
  const clock = q.match(/\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/)
  if (!clock || +clock[1] > 12 || !+clock[1] || +(clock[2] || 0) > 59)
    return ask('What time should I check on ' + label + '? Include AM or PM.')
  const at = ((+clock[1] % 12) + (clock[3] === 'pm' ? 12 : 0)) * 60 + Number(clock[2] || 0)
  const shown = time(String(Math.floor(at / 60)).padStart(2, '0') + ':' + String(at % 60).padStart(2, '0'))
  if (!windows.some((w) => minutes(w.open) <= at && at < minutes(w.close)))
    return reply(
      label +
        ' · ' +
        shown +
        ' falls outside regular hours (' +
        windows.map((w) => time(w.open) + ' to ' + time(w.close)).join(', ') +
        ').',
    )
  const busy = [...active, ...read.bookings([day])].filter(
    (o) => minutes(o.start) <= at && minutes(o.end) > at && !['front-desk', 'admin'].includes(o.kind),
  )
  if (busy.some((o) => !o.roomId) || !locations[0].rooms?.length)
    return missing('Room assignments are incomplete.')
  const free = locations[0].rooms.filter((r) => !busy.some((o) => o.roomId === r.id))
  return reply(
    label +
      ' at ' +
      shown +
      ' · ' +
      (free.length
        ? 'Rooms without a calendar booking include ' + list(free.map((r) => r.name)) + '.'
        : 'All rooms have bookings.'),
  )
}

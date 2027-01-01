import { date, nativeAvailability, type NativeSchool } from '@/lib/enrollment/native-enrollment'
import { offeredLengths } from '@/lib/school-setup-content'
import { schoolLocalToday } from '@/lib/reporting-contract'
import { bookingReason } from '@/lib/academy/academy-calendar-booking'
import type { AcademyWorkspaceState } from '@/lib/academy/academy-workspace-storage'
import { betaCalendarOccurrences, type CalendarOccurrence } from '@/lib/academy/beta-academy-calendar'

export type SlotContext = { source?: string; makeup?: boolean; teacher: string; service: string; day: string; duration: number; after: number }
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const clock = (n: number) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
const label = (n: number) => (Math.floor(n / 60) % 12 || 12) + clock(n).slice(2) + (n >= 720 ? ' PM' : ' AM')
const clean = (s: string) => s.toLowerCase().replace(/['’]s\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const shift = (day: string, n: number) => new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10)

export function availabilityAnswer(school: NativeSchool, calendar: CalendarOccurrence[], workspace: AcademyWorkspaceState, question: string, prior?: SlotContext, now = new Date(), source?: CalendarOccurrence, semi = false) {
  const ask = (answer: string) => ({ status: 'clarify', question, answer })
  const q = question.toLowerCase()
  if (/\b(weekly|permanent|recurring|every|series|transfer|back.to.back|hold|book|move|cancel|reschedule)\b/.test(q))
    return ask('I can check a single opening. Which teacher, instrument and date should I look up?')
  const words = ' ' + clean(q) + ' '
  const mentions = (name: string) => !!clean(name) && words.includes(' ' + clean(name) + ' ')
  const exact = school.teachers.filter(t => mentions(t.name))
  const teachers = exact.length ? exact : school.teachers.filter(t => mentions(t.name.split(' ')[0]))
  const services = school.services.filter(s => mentions(s.values.name))
  const teacher = !source && teachers.length ? teachers[0] : school.teachers.find(t => t.id === prior?.teacher)
  const service = !source && services.length ? services[0] : school.services.find(s => s.id === prior?.service)
  if (!teacher || teachers.length > 1) return ask('Which teacher should I check? Use their full name.')
  if (!service || services.length > 1) return ask('Which instrument should I check?')
  const instrument = service.values.name
  if (!teacher.instruments.includes(instrument)) return ask(teacher.name + ' isn’t listed for ' + instrument + '.')
  const lengths = offeredLengths(service.values, semi ? 'semi' : 'private')
  const duration = Number(q.match(/\b(\d+)\s*[- ]?min(?:ute)?s?\b/)?.[1] ?? prior?.duration ?? lengths[0])
  if (!lengths.includes(duration)) return ask('I couldn’t verify that private lesson length for ' + instrument + '.')
  if (!school.timezone) return ask('I couldn’t verify the school time zone.')
  const today = schoolLocalToday(now, school.timezone)
  const days = weekdays.filter(mentions)
  if (/\b(?:last|next)\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d|\d\/\d/.test(q))
    return ask('Which date should I check? Use YYYY-MM-DD.')
  const iso = q.match(/\b\d{4}-\d\d-\d\d\b/g) ?? []
  if (days.length + iso.length + Number(mentions('tomorrow')) + Number(mentions('today')) > 1 ||
      /\b(?:next week|next month|week after|yesterday)\b/.test(q)) return ask('Give me one date in YYYY-MM-DD format.')
  let day = iso[0] || prior?.day
  if (days.length) day = shift(today, (weekdays.indexOf(days[0]) - new Date(today).getUTCDay() + 7) % 7)
  if (mentions('tomorrow')) day = shift(today, 1)
  if (mentions('today')) day = today
  if (!date(day)) return ask('Which day should I check?')
  if (day < today || day < school.starts_on || day > school.through_date) return ask('That day falls outside the upcoming calendar dates I can verify.')
  const times = [...q.matchAll(/\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/g)]
  const time = times[0]
  if (times.length > 1 || (time && (+time[1] < 1 || +time[1] > 12 || +(time[2] || 0) > 59)) ||
      (!time && /\b(?:at|after|around|before)\s*\d|\d:\d|\b(?:noon|morning|evening|afternoon)\b/.test(q)) ||
      /\b(?:before|until|between)\b/.test(q)) return ask('Which start time should I check? Include AM or PM.')
  const after = time ? (+time[1] % 12 + (time[3] === 'pm' ? 12 : 0)) * 60 + Number(time[2] || 0) : prior?.after ?? 0
  if (!Number.isInteger(after) || after < 0 || after >= 1440) return ask('Which start time should I check?')
  const current = new Intl.DateTimeFormat('en-GB', { timeZone: school.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
  const rooms = school.rooms.filter(r => r.service_ids.includes(service.id) && r.capacity >= (semi ? 3 : 2))
  if (!rooms.length) return ask('I couldn’t verify a suitable room for ' + instrument + '.')
  const data = workspace.snapshot.data
  const local = betaCalendarOccurrences(data, [], [], [day])
  const student = source?.studentIds[0]
  const sourceRows = source && school.occurrences.filter(o => o.person_id === student && o.teacher_id === source.teacherId &&
    o.wall_start.slice(0, 16) === source.date + 'T' + source.start && o.duration === duration)
  const occurrences = sourceRows?.length === 1 ? school.occurrences.filter(o => o !== sourceRows[0]) : school.occurrences
  const entries = [...local, ...calendar.filter(o => o !== source)].filter(o => o.date === day && o.status !== 'Cancelled')
  const options: { time: number; room: string }[] = []
  if (entries.some(o => !/^\d{2}:\d{2}$/.test(o.start) || !/^\d{2}:\d{2}$/.test(o.end) || o.end <= o.start))
    return ask('I couldn’t verify all bookings for that date. Check Calendar before offering a time.')
  for (let n = Math.ceil((after + (/\bafter\b/.test(q) ? 1 : 0)) / 30) * 30; n + duration < 1440 && options.length < 3; n += 30) {
    const start = clock(n)
    if ((day === today && start <= current) || (source?.date === day && source.start === start)) continue
    const busy = entries.filter(o => o.start < clock(n + duration) && o.end > start)
    if (student && busy.some(o => o.studentIds.includes(student))) continue
    if (busy.some(o => o.teacherId === teacher.id || o.teacherIds?.includes(teacher.id) || o.teacherName === teacher.name)) continue
    const room = rooms.find(r => !busy.some(o => o.roomId === r.room_id || (!o.roomId && o.room && r.name.endsWith(' / ' + o.room))) &&
      !bookingReason({ data, setup: workspace.setup, groups: [], occurrences: entries }, {
        id: 'agent-probe', kind: 'lesson', title: instrument, date: day, time: start, duration,
        serviceId: service.id, teacherId: teacher.id, roomId: r.room_id, studentIds: [], groupId: '',
        repeat: 'once', until: day, publicOnly: false, status: 'Scheduled', requiredCapacity: semi ? 3 : 2,
      }, false) &&
      nativeAvailability({ ...school, occurrences, rooms: [r], teachers: [teacher] }, day, start, {
        id: 'availability', studentId: student, instrument, serviceId: service.id, teacher: teacher.name, service: semi ? 'Semi-private' : 'Private',
        day, time: start, start: day, duration: String(duration), frequency: 'À-la-carte',
      }).length === 1)
    if (room) options.push({ time: n, room: room.name })
  }
  const when = new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })
  const sameDay = prior?.day === day
  const changingLength = sameDay && prior.duration !== duration
  const prefix = /\bafter\b/.test(q) || changingLength ? '' : after % 30
    ? 'Lessons start on the hour or half hour. '
    : after && options[0]?.time !== after ? label(after) + ' is unavailable. ' : ''
  const sameRoom = options.every(slot => slot.room === options[0].room)
  const list = new Intl.ListFormat('en-US', { type: 'disjunction' }).format(
    options.map(slot => label(slot.time) + (sameRoom ? '' : ' in ' + slot.room)),
  )
  const where = sameRoom && options.length ? ' in ' + options[0].room : ''
  const subject = changingLength ? 'For a ' + duration + '-minute lesson, ' + teacher.name :
    sameDay ? teacher.name : 'On ' + when + ', ' + teacher.name
  const lesson = changingLength ? '' : ' for a ' + duration + '-minute ' + instrument + ' lesson'
  const answer = options.length ? subject + ' has openings' + lesson + ' at ' + list + where + '.' :
    subject + ' has no matching openings' + lesson + (after ? ' from ' + label(after) + ' onward.' : '.')
  return {
    status: 'answered', question, schedule: { teacher: teacher.id, service: service.id, day, duration, after },
    openings: options.length ? {
      teacher: teacher.name, instrument, duration, date: when, notice: prefix.trim(),
      slots: options.map(slot => ({ start: label(slot.time), end: label(slot.time + duration), room: slot.room })),
    } : undefined,
    answer: prefix + answer,
  }
}

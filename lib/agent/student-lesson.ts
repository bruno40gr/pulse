import type { CalendarOccurrence } from '@/lib/academy/beta-academy-calendar'
import type { AcademyWorkspaceState } from '@/lib/academy/academy-workspace-storage'
import type { NativeSchool } from '@/lib/enrollment/native-enrollment'
import { schoolLocalToday } from '@/lib/reporting-contract'
import { availabilityAnswer, type SlotContext } from './availability'

type Credit = { credit: string; subject: string; minutes: number; booking: string | null; scheduled: string | null; expires: string | null; timezone: string }
type ReadMakeups = (input: { action: 'list'; enrollment: string } | { action: 'times'; credit: string; start: string }) => Promise<{ credits?: Credit[]; times?: string[] }>
const words = (s: string) => s.toLowerCase().replace(/['’]s\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))
const showDay = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const showTime = (time: string) => (Number(time.slice(0, 2)) % 12 || 12) + time.slice(2, 5) + (time < '12:00' ? ' AM' : ' PM')
const sameSource = (o: CalendarOccurrence) => JSON.stringify([o.id, o.seriesRevision, o.date, o.start, o.end, o.teacherId, o.studentIds, o.serviceId, o.enrollmentId])

export async function studentLesson(school: NativeSchool, calendar: CalendarOccurrence[], workspace: AcademyWorkspaceState,
  question: string, previous: SlotContext | undefined, read: ReadMakeups, now = new Date(), handoff = false) {
  const clarify = (answer: string) => ({ status: 'clarify', question, answer })
  if (!handoff && /\b(?:weekly|recurring|series|permanent\w*|every|cancel|hold|transfer|confirm)\b/i.test(question))
    return clarify('I can check one upcoming private lesson. Which lesson should I check?')
  const makeup = /\b(?:make[ -]?ups?|credits?|expir\w*)\b/i.test(question)
  const move = /\b(?:move|reschedule|moving|rescheduling)\b/i.test(question)
  const explain = previous?.source && /^is (?:this|that) a /i.test(question)
  if (!explain && makeup && move) return clarify('Do you want to move the regular lesson or add a makeup?')
  const query = ' ' + words(question) + ' '
  const includes = (s: string) => !!s && query.includes(' ' + words(s) + ' ')
  if (!school.timezone) return clarify('I couldn’t verify the school time zone.')
  const today = schoolLocalToday(now, school.timezone)
  const current = new Intl.DateTimeFormat('en-GB', { timeZone: school.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
  const lessons = calendar.filter(o => o.kind === 'lesson' && o.status === 'Scheduled' && o.serviceType === 'private' &&
    o.privateMakeup === false && o.studentIds.length === 1 && o.enrollmentId && o.teacherId && o.serviceId &&
    (o.date > today || (o.date === today && o.start > current)))
  let source: CalendarOccurrence | undefined
  if (previous?.source) {
    source = lessons.find(o => sameSource(o) === previous.source)
    if (!source) return clarify('The original lesson changed. Ask again with the student’s name and instrument.')
  } else {
    const possessive = question.match(/(?:move|reschedule|does|check|for)\s+(.+?)['’]s\b/i)?.[1]
    const people = school.people.filter(p => p.firstName && includes(p.firstName) && (!possessive ||
      [words(p.firstName), words(p.firstName + ' ' + p.lastName)].includes(words(possessive))))
    const full = people.filter(p => p.lastName && includes(p.firstName + ' ' + p.lastName))
    const matches = full.length ? full : people
    if (matches.length !== 1) return clarify('Which student should I check? Include their full name and instrument.')
    const services = school.services.filter(s => includes(s.values.name))
    if (services.length > 1) return clarify('Which instrument should I check?')
    if (!services.length && /\b(?:piano|voice|guitar|violin|drums|saxophone|cello|flute)\b/i.test(question))
      return clarify('I couldn’t match that instrument to a school service.')
    const choices = lessons.filter(o => o.studentIds[0] === matches[0].id && (!services.length || o.serviceId === services[0].id))
      .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
    if (!choices.length) return clarify('I couldn’t find an upcoming regular private lesson for that student and instrument.')
    if (new Set(choices.map(o => o.enrollmentId)).size !== 1) return clarify('I found multiple enrollments. Choose the lesson in Calendar.')
    source = choices[0]
  }
  const lesson = source
  const person = school.people.find(p => p.id === lesson.studentIds[0])
  if (!person || !lesson.enrollmentId || !lesson.teacherId || !lesson.serviceId) return clarify('I couldn’t verify the student on that lesson.')
  const student = person.firstName + ' ' + person.lastName
  const duration = minutes(lesson.end) - minutes(lesson.start)
  const context = { source: sameSource(lesson), teacher: lesson.teacherId, service: lesson.serviceId, duration,
    day: previous?.day || '', after: previous?.after || 0 }
  const target = question.split(/\s+(?:to|for)\s+(?=(?:this )?(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tomorrow|\d{4}-)/i)
  const dayWords = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:today|tomorrow)\b|\d{4}-\d\d-\d\d/gi
  if (target.length > 1 && target[0].match(dayWords)) {
    const weekday = new Date(lesson.date).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
    if (!target[0].match(dayWords)?.every(d => [weekday.toLowerCase(), lesson.date].includes(d.toLowerCase())))
      return clarify('The requested lesson doesn’t match the next lesson on the calendar. Check the original date.')
  }
  const destination = target.at(-1) ?? question
  const sourceLabel = student + ' · ' + lesson.program + ' · ' + showDay(lesson.date) + ' at ' + showTime(lesson.start)
  if (handoff) {
    if (!previous?.source) return clarify('Which student and lesson should I check?')
    const extra = makeup || (!move && previous.makeup === true)
    if (extra) {
      const { credits } = await read({action:'list',enrollment:lesson.enrollmentId})
      if (!Array.isArray(credits)) throw new Error('Makeups unavailable')
      if (!credits.some(c => !c.booking && !c.scheduled && (!c.expires || Date.parse(c.expires) > now.getTime())))
        return {status:'answered',question,answer:student + ' has no unused makeup credits for this enrollment.'}
    }
    return {status:'answered',question,openCalendar:true,schedule:{...context,makeup:extra},
      answer:sourceLabel + '. ' + (extra
        ? 'Open the lesson in Calendar and choose Makeups to review the credit and book an extra lesson.'
        : 'Open the lesson in Calendar and choose Reschedule lesson. Select the new time and review the change before confirming.')}
  }
  if (explain) return {
    status: 'answered', question, schedule: { ...context, makeup: !!previous?.makeup },
    answer: previous?.makeup
      ? 'These times are for an extra makeup. The regular lesson stays on ' + showDay(lesson.date) + '.'
      : 'This is a one-time reschedule of the ' + showDay(lesson.date) + ' lesson. It doesn’t use a makeup credit.',
  }
  if (makeup || previous?.makeup) {
    const { credits } = await read({ action: 'list', enrollment: lesson.enrollmentId })
    if (!Array.isArray(credits)) throw new Error('Makeups unavailable')
    const available = credits.filter(c => !c.booking && !c.scheduled && (!c.expires || Date.parse(c.expires) > now.getTime()))
    if (!available.length) return { status: 'answered', question, answer: student + ' has no unused makeup credits for this enrollment.' }
    const credit = available[0]
    if (!credit.credit || !credit.timezone || !Number.isInteger(credit.minutes) || credit.minutes <= 0)
      throw new Error('Incomplete credit')
    const expiry = credit.expires ? ' Expires ' + showDay(schoolLocalToday(new Date(credit.expires), credit.timezone)) + '.' : ' No expiration date is listed.'
    const summary = student + ' has ' + available.length + ' unused ' + lesson.program + ' makeup credit' + (available.length === 1 ? '.' + expiry : 's. Earliest available credit is ' + credit.minutes + ' minutes.' + expiry)
    const schedule = { ...context, makeup: true, duration: credit.minutes }
    const day = destination.match(dayWords)
    const time = destination.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i)
    if (/\b(?:next week|next month|yesterday|next (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(destination))
      return clarify('Which exact date should I check? Use YYYY-MM-DD.')
    const requested = day?.[0]?.toLowerCase() || context.day
    if (/\bexpir\w*\b/i.test(question) && !day && !time)
      return { status: 'answered', question, schedule, answer: summary }
    if (!requested) return { status: 'answered', question, schedule: { ...schedule, day: '' }, answer: summary }
    if ((day?.length ?? 0) > 1 || available.length !== 1) return clarify(summary + ' Check the specific credit and time in Makeups.')
    const index = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].indexOf(requested)
    const offset = index >= 0 ? (index - new Date(today).getUTCDay() + 7) % 7 : requested === 'tomorrow' ? 1 : 0
    const date = requested.includes('-') ? requested : new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0,10)
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date || date < today)
      return clarify('Which upcoming date should I check?')
    schedule.day = date
    if (time && (+time[1] < 1 || +time[1] > 12 || +(time[2] || 0) > 59))
      return clarify('Which time should I check? Include AM or PM.')
    const after = time ? ((+time[1] % 12) + (time[3].toLowerCase() === 'pm' ? 12 : 0)) * 60 + Number(time[2] || 0) : previous?.after
    if (!after || !Number.isInteger(after) || after < 0 || after >= 1440)
      return { status: 'answered', question, schedule, answer: summary + ' What time on ' + showDay(date) + ' should I check?' }
    schedule.after = after
    const start = date + 'T' + String(Math.floor(after / 60)).padStart(2, '0') + ':' + String(after % 60).padStart(2, '0')
    if (date === today && start.slice(11) <= current) return clarify('Which upcoming time should I check?')
    if (credit.expires && date > schoolLocalToday(new Date(credit.expires), credit.timezone))
      return { status: 'answered', question, schedule, answer: summary + ' That date is past the credit’s expiration.' }
    const { times } = await read({ action: 'times', credit: credit.credit, start })
    if (!Array.isArray(times)) throw new Error('Times unavailable')
    const slots = times.filter(t => t.startsWith(date + 'T') && t >= start).slice(0, 3).map(t => {
      const end = new Date(Date.parse(t + ':00Z') + credit.minutes * 60000).toISOString()
      return { start: showTime(t.slice(11)), end: showTime(end.slice(11)), room: '' }
    })
    return {
      status: 'answered', question, schedule,
      openings: slots.length ? {
        student, instrument: lesson.program + ' makeup', duration: credit.minutes,
        date: showDay(date), notice: summary, slots,
      } : undefined,
      answer: summary + ' ' + (slots.length
        ? 'Extra ' + credit.minutes + '-minute lesson on ' + showDay(date) + ' at ' + slots.map(s => s.start).join(', ') + '.'
        : 'No eligible times in the two-hour search window.'),
    }
  }

  if (/\b(?:with|instead|different teacher)\b/i.test(question) || /\d+[- ]?min/i.test(question))
    return clarify('This check keeps the scheduled teacher and ' + duration + '-minute length.')
  if (!destination.match(dayWords) && !context.day)
    return { status: 'answered', question, schedule: context, answer: sourceLabel + ' with ' + lesson.teacherName + ' for ' + duration + ' minutes. Which day should I check?' }
  const slots = availabilityAnswer(school, calendar, workspace, destination.replace(/\b(move|reschedule)\b/gi, ''), context, now, lesson)
  if (!('openings' in slots) || !slots.openings)
    return { ...slots, schedule: { ...context, ...('schedule' in slots ? slots.schedule : {}) }, question, answer: sourceLabel + '. ' + slots.answer }
  return { ...slots, question, schedule: { ...slots.schedule, source: context.source },
    openings: { ...slots.openings, notice: 'Current lesson · ' + sourceLabel + '. ' + slots.openings.notice } }
}

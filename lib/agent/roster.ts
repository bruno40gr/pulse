import type { CalendarOccurrence } from '../academy/beta-academy-calendar'
import type { NativeSchool } from '../enrollment/native-enrollment'
import { isIsoDay, schoolLocalToday } from '../reporting-contract'

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const shift = (day: string, days: number) => new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10)

export function rosterAnswer(school: Pick<NativeSchool, 'timezone' | 'starts_on' | 'through_date'>,
  calendar: CalendarOccurrence[], question: string, previous: unknown, now = new Date()) {
  const clarify = (answer: string) => ({ status: 'clarify', question, answer })
  const unavailable = { status: 'unavailable', question, answer: 'I couldn’t verify the full student roster for that date.' }
  if (!school.timezone || !isIsoDay(school.starts_on) || !isIsoDay(school.through_date)) return unavailable
  const display = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
  try { new Intl.DateTimeFormat('en', { timeZone: school.timezone }) } catch { return unavailable }
  const today = schoolLocalToday(now, school.timezone)
  const q = question.toLowerCase().replace(/\bstudnets\b/g, 'students')
  const iso = q.match(/\b\d{4}-\d\d-\d\d\b/g) ?? []
  const days = q.match(/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/g) ?? []
  const relative = q.match(/\b(?:today|tomorrow)\b/g) ?? []
  const number = q.match(/(?:mon|tues|wednes|thurs|fri|satur|sun)day\s+(\d{1,2})(?:st|nd|rd|th)?\b/)
  if (days.length > 1 || relative.length > 1 || iso.length > 1 || /\b(next|last|week|month|yesterday)\b/.test(q))
    return clarify('Which single date should I check? Use YYYY-MM-DD.')
  const rest = q.replace(/\b\d{4}-\d\d-\d\d\b/g, '').replace(/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b(?:\s+\d{1,2}(?:st|nd|rd|th)?\b)?/g, '')
    .replace(/\b(?:how|many|students?|kids|people|are|is|we|have|do|does|our|there|coming|in|on|for|the|this|at|school|academy|tomorrow|today|scheduled|expected|attendance|roster|headcount|count|total|what|about|and|im|i|m|asking|can|you|tell|me|show|please|will|be|lessons?|s|of|number)\b/g, '')
  if (/[\p{L}\d]/u.test(rest)) return clarify('I can count everyone scheduled for lessons on one date. Which day should I check?')
  const weekday = weekdays.indexOf(days[0] ?? '')
  const offset = (weekday - new Date(today).getUTCDay() + 7) % 7
  const named = relative.length ? shift(today, relative[0] === 'tomorrow' ? 1 : 0) : undefined
  const day = iso[0] || named || (weekday >= 0 ? shift(today, offset) : previous)
  if (!isIsoDay(day) || (named && named !== day) || (weekday >= 0 && new Date(day).getUTCDay() !== weekday) ||
    (number && Number(number[1]) !== Number(day.slice(-2)))) return clarify('Which date should I check for scheduled students? Use YYYY-MM-DD.')
  if (day < school.starts_on || day > school.through_date) return unavailable
  const lessons = calendar.filter(o => o.kind === 'lesson' && o.date === day && o.status !== 'Cancelled')
  if (lessons.some(o => o.status !== 'Scheduled' || !o.studentIds.length || !Array.isArray(o.studentNames) ||
    o.studentNames.length > o.studentIds.length || o.studentIds.some(id => !id?.trim() || id === 'null'))) return unavailable
  const count = new Set(lessons.flatMap(o => o.studentIds)).size
  const label = display.format(new Date(day))
  const total = count === 1 ? '1 student is' : count + ' students are'
  const parts = ['private', 'semi-private', 'group'].flatMap(type => {
    const n = lessons.filter(o => o.serviceType === type).length
    return n ? [n + ' ' + (type === 'group' ? 'group class' + (n === 1 ? '' : 'es') : type + ' lesson' + (n === 1 ? '' : 's'))] : []
  })
  const breakdown = parts.length && lessons.every(o => ['private', 'semi-private', 'group'].includes(o.serviceType))
    ? ' across ' + new Intl.ListFormat('en').format(parts) : ''
  return { status: 'answered', question, schedule: { kind: 'roster', day },
    answer: total + ' scheduled for ' + label + breakdown + '.' }
}

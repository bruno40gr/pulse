import type { EnrollmentDraftRecord } from './academy-enrollment-drafts'
import type { EnrollmentPerson, LessonChoice } from './academy-staff-enrollment'
import { validOperationalSeries, type OperationalSeries } from '@/lib/operational-calendar-view'

export const nativeEnrollmentEvent = 'pulse:native-enrollment-changed'
export const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)
export const date = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v
export type NativeSchool = {
  levels: { id: string; name: string }[]
  revision: number; timezone: string; through_date: string; starts_on: string
  people: EnrollmentPerson[]
  /** Display-only account summaries that may be used as an existing account payer. */
  payerAccounts?: { account_id: string; name: string; email: string; phone: string }[]
  services: { id: string; values: Record<string, string> }[]
  teachers: { id: string; name: string; instruments: string[]; values: Record<string, string> }[]
  rooms: { location_id: string; room_id: string; name: string; capacity: number; service_ids: string[] }[]
  occurrences: { person_id: string; teacher_id: string; location_id: string; room_id: string; wall_start: string; duration: number }[]
  blocks: { start: string; end: string; teacher_person_id?: string; location_id?: string; room_id?: string }[]
}
export type NativeEnrollmentProposal = {
  operation_id: string; settings_revision: number; contact: EnrollmentPerson; students: EnrollmentPerson[]
  lessons: { enrollment_id: string; series_id: string; student_key: string; teacher_person_id: string; service_id: string; level_id: string; format: 'private' | 'group' | 'semi-private'; location_id: string; room_id: string; starts_on: string; through_date: string; lesson_time: string; duration_minutes: number; frequency: string }[]
}
const object = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const keys = (v: Record<string, unknown>, expected: string) => Object.keys(v).sort().join(',') === expected
const person = (v: unknown): v is EnrollmentPerson => object(v) && keys(v, 'activeTeacher,birthday,email,firstName,id,lastName,phone') && typeof v.id === 'string' && (uuid(v.id) || /^local-[a-f0-9-]{36}$/.test(v.id) || /^account:[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v.id)) && ['firstName', 'lastName'].every(k => typeof v[k] === 'string' && (v[k] as string).trim().length > 0 && (v[k] as string).length <= 100) && ['email', 'phone', 'birthday'].every(k => typeof v[k] === 'string' && (v[k] as string).length <= 254) && (v.email === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v.email))) && (v.birthday === '' || date(v.birthday)) && v.activeTeacher === false
export function nativeProposal(v: unknown): NativeEnrollmentProposal | null {
  if (!object(v) || !keys(v, 'contact,lessons,operation_id,settings_revision,students') || !uuid(v.operation_id) || !Number.isSafeInteger(v.settings_revision) || Number(v.settings_revision) < 0 || !person(v.contact) || (!v.contact.email.trim() && !v.contact.phone.trim()) || !Array.isArray(v.students) || !v.students.length || v.students.length > 10 || !v.students.every(person) || new Set(v.students.map(p => p.id)).size !== v.students.length || !Array.isArray(v.lessons) || !v.lessons.length || v.lessons.length > 20) return null
  for (const l of v.lessons) {
    if (!object(l) || !keys(l, 'duration_minutes,enrollment_id,format,frequency,lesson_time,level_id,location_id,room_id,series_id,service_id,starts_on,student_key,teacher_person_id,through_date') || !['private', 'group', 'semi-private'].includes(String(l.format)) || typeof l.level_id !== 'string' || !l.level_id.trim() || l.level_id.length > 200 || !uuid(l.enrollment_id) || !uuid(l.series_id) || !uuid(l.teacher_person_id) || !v.students.some(p => p.id === l.student_key) || !['Monthly subscription', 'À-la-carte'].includes(String(l.frequency)) || !date(l.starts_on) || !date(l.through_date) || l.through_date < l.starts_on || Date.parse(l.through_date) - Date.parse(l.starts_on) > 366 * 86400000 || (l.frequency === 'À-la-carte' && l.starts_on !== l.through_date) || typeof l.lesson_time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d:00$/.test(l.lesson_time) || !/(00|30):00$/.test(l.lesson_time) || !Number.isInteger(l.duration_minutes) || Number(l.duration_minutes) < 5 || Number(l.duration_minutes) > 480 || Number(l.lesson_time.slice(0, 2)) * 60 + Number(l.lesson_time.slice(3, 5)) + Number(l.duration_minutes) >= 1440 || !['location_id', 'room_id', 'service_id'].every(k => typeof l[k] === 'string' && (l[k] as string).trim().length > 0 && (l[k] as string).length <= 200)) return null
  }
  const groupLessons = (v.lessons as NativeEnrollmentProposal['lessons']).filter(l => l.format !== 'private')
  if (groupLessons.length && (groupLessons.length !== v.lessons.length || groupLessons[0].format === 'semi-private' && groupLessons.length > 2 || new Set(groupLessons.map(l => [l.format, l.service_id, l.teacher_person_id, l.location_id, l.room_id, l.starts_on, l.through_date, l.lesson_time, l.duration_minutes, l.level_id, l.frequency, l.series_id].join('|'))).size !== 1)) return null
  if (!groupLessons.length && new Set(v.lessons.flatMap(l => [l.enrollment_id, l.series_id])).size !== v.lessons.length * 2) return null
  if (groupLessons.length && new Set(v.lessons.map(l => l.enrollment_id)).size !== v.lessons.length) return null
  if (v.students.some(p => !(v.lessons as NativeEnrollmentProposal['lessons']).some(l => l.student_key === p.id))) return null
  return v as NativeEnrollmentProposal
}
/**
 * A minor cannot be the payer of their own enrollment: that is how a household
 * ends up with a child-named account (Quach, Berns). Adult self-enrollment stays
 * allowed. Pure, so the route and its tests share one rule.
 */
export function studentIsOwnPayer(contact: { id: string; birthday?: string }, students: readonly { id: string }[], today = new Date().toISOString().slice(0, 10)): boolean {
  if (!students.some(student => student.id === contact.id)) return false
  const birthday = contact.birthday
  if (!birthday || !/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return false
  const age = Number(today.slice(0, 4)) - Number(birthday.slice(0, 4)) - (today.slice(5) < birthday.slice(5) ? 1 : 0)
  return age < 18
}

const snapshotPerson = (p: EnrollmentPerson): EnrollmentPerson => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, email: p.email, phone: p.phone, birthday: p.birthday || '', activeTeacher: false })
const clockMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const endClock = (time: string, duration: number) => {
  const total = clockMinutes(time) + duration
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}
const roomFitsService = (room: NativeSchool['rooms'][number], serviceId: string) => room.capacity >= 2 && room.service_ids.includes(serviceId)
/** One room on one date; recurring lessons are checked date by date. */
function roomFreeOn(school: NativeSchool, room: NativeSchool['rooms'][number], day: string, time: string, duration: number) {
  if (!date(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isFinite(duration) || duration < 5) return false
  const wall = `${day}T${time}:00`, until = `${day}T${endClock(time, duration)}:00`
  if (school.blocks.some(b => b.location_id === room.location_id && b.room_id === room.room_id && wall < b.end && b.start < until)) return false
  if (school.occurrences.some(o => o.location_id === room.location_id && o.room_id === room.room_id && wall < new Date(Date.parse(`${o.wall_start}Z`) + o.duration * 60000).toISOString().slice(0, 19) && o.wall_start < until)) return false
  return true
}
function lessonDays(school: NativeSchool, lesson: LessonChoice) {
  if (!date(lesson.start)) return []
  const through = lesson.frequency === 'À-la-carte' ? lesson.start : school.through_date
  if (!date(through) || through < lesson.start) return []
  const days: string[] = []
  for (let t = Date.parse(lesson.start); t <= Date.parse(through); t += 86400000) {
    if (new Date(t).getUTCDay() === new Date(lesson.start).getUTCDay()) days.push(new Date(t).toISOString().slice(0, 10))
  }
  return days
}
/** Choose the smallest compatible room that is free for every occurrence. */
export function nativeRoomFor(school: NativeSchool, lesson: LessonChoice, used: readonly { room_id: string; days: readonly string[]; start: number; end: number }[] = []) {
  const duration = Number(lesson.duration), start = clockMinutes(lesson.time), end = start + duration, days = lessonDays(school, lesson)
  return school.rooms
    .filter(room => roomFitsService(room, lesson.serviceId || ''))
    .filter(room => !used.some(use => use.room_id === room.room_id && use.start < end && start < use.end && use.days.some(day => days.includes(day))))
    .filter(room => days.every(day => roomFreeOn(school, room, day, lesson.time, duration)))
    .sort((a, b) => a.capacity - b.capacity || a.name.localeCompare(b.name))[0] || null
}
export function enrollmentProposal(record: EnrollmentDraftRecord, school: NativeSchool, operation: string, ids: Record<string, { enrollment: string; series: string }>): NativeEnrollmentProposal {
  const draft = record.draft
  if (!draft.contact || draft.payment !== 'later' || draft.payer === 'other' || draft.consent.termsAccepted || draft.consent.serviceSms) throw new Error('Use the selected account holder. Payments and account-holder consent are completed separately.')
  const students = [draft.student, ...draft.additionalStudents].filter((p): p is EnrollmentPerson => Boolean(p))
  const usedRooms: { room_id: string; days: readonly string[]; start: number; end: number }[] = []
  const groupLessons = draft.lessons.filter(lesson => lesson.service !== 'Private')
  const sharedSeries = groupLessons.length ? ids[groupLessons[0].id]?.series : undefined
  let groupRoom: NativeSchool['rooms'][number] | null = null
  const proposal = nativeProposal({ operation_id: operation, settings_revision: school.revision, contact: snapshotPerson(draft.contact), students: students.map(snapshotPerson), lessons: draft.lessons.map(l => {
    const teacher = school.teachers.find(t => t.name === l.teacher)
    const group = l.service !== 'Private'
    const room = group ? (groupRoom || nativeRoomFor(school, l, [])) : nativeRoomFor(school, l, usedRooms)
    if (!teacher || !ids[l.id] || (l.service !== 'Private' && l.service !== 'Group' && l.service !== 'Semi-private')) throw new Error('Choose a verified private, semi-private or group lesson instructor and service.')
    if (!room) throw new Error('No compatible room is available for every lesson date. Choose another time.')
    if (!/^\d{2}:(00|30)$/.test(l.time)) throw new Error('Lesson starts are on the hour or half hour.')
    if (group) { groupRoom = groupRoom || room; if (!sharedSeries || sharedSeries !== ids[l.id].series) throw new Error('Shared lessons must use one session and time.') }
    else usedRooms.push({ room_id: room.room_id, days: lessonDays(school, l), start: clockMinutes(l.time), end: clockMinutes(l.time) + Number(l.duration) })
    return { enrollment_id: ids[l.id].enrollment, series_id: group ? sharedSeries! : ids[l.id].series, student_key: l.studentId || draft.student?.id || '', teacher_person_id: teacher.id, service_id: l.serviceId || '', level_id: l.levelId || '', format: group ? (l.service === 'Semi-private' ? 'semi-private' : 'group') : 'private', location_id: room.location_id, room_id: room.room_id, starts_on: l.start, through_date: l.frequency === 'À-la-carte' ? l.start : school.through_date, lesson_time: `${l.time}:00`, duration_minutes: Number(l.duration), frequency: l.frequency }
  }) })
  if (!proposal) throw new Error('Check students, saved services, rooms, dates and lesson choices before review.')
  return proposal
}
/** Shared review identity: one proposal, one settings revision, one review window. */
export function nativeEnrollmentApproval(p: NativeEnrollmentProposal) {
  return { series_id: p.operation_id, revision: p.settings_revision, reason: 'Native enrollment review', scope: 'series_from_date' as const, patch: { domain: 'native-enrollment-v1', proposal: p } }
}
export type NativeEnrollmentResult = { operation_id: string; account_id: string; contact_person_id: string | null; settings_revision: number; registration_status: 'required'; payment_status: 'not_collected'; enrollments: { enrollment_id: string; person_id: string; student_id: string; series: OperationalSeries }[]; fingerprint?: string; version?: number }
export function validNativeResult(v: unknown, p: NativeEnrollmentProposal, preview: boolean): v is NativeEnrollmentResult {
  const accountPayer = p.contact.id.startsWith('account:')
  if (!object(v) || v.operation_id !== p.operation_id || !uuid(v.account_id) || (!accountPayer && !uuid(v.contact_person_id)) || (accountPayer && (v.contact_person_id !== null || v.account_id !== p.contact.id.slice(8))) || v.settings_revision !== p.settings_revision + 1 || v.registration_status !== 'required' || v.payment_status !== 'not_collected' || !Array.isArray(v.enrollments) || v.enrollments.length !== p.lessons.length || (preview && (v.version !== 1 || typeof v.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(v.fingerprint)))) return false
  return v.enrollments.every((e, i) => {
    const l = p.lessons[i]
    if (!object(e) || e.enrollment_id !== l.enrollment_id || !uuid(e.person_id) || !uuid(e.student_id) || !validOperationalSeries(e.series, preview) || e.series.id !== l.series_id || e.series.revision !== 0 || e.series.starts_on !== l.starts_on || e.series.through_date !== l.through_date || e.series.segments.length !== 1) return false
    const s = e.series.segments[0], dates: string[] = []
    for (let t = Date.parse(l.starts_on); t <= Date.parse(l.through_date); t += 86400000) if (new Date(t).getUTCDay() === new Date(l.starts_on).getUTCDay()) dates.push(new Date(t).toISOString().slice(0, 10))
    return s.teacher_person_id === l.teacher_person_id && s.lesson_time === l.lesson_time && s.duration_minutes === l.duration_minutes && e.series.occurrences.length === dates.length && e.series.occurrences.every((o, n) => o.original_date === dates[n] && o.wall_start === `${dates[n]}T${l.lesson_time}` && o.teacher_person_id === l.teacher_person_id && o.duration_minutes === l.duration_minutes && o.status === 'confirmed' && !o.is_exception)
  })
}
/** Reuse one availability grid across selections without changing its result. */
export function createNativeAvailability(school: NativeSchool) {
  const cache = new Map<string, ReturnType<typeof nativeAvailability>>()
  return (day: string, time: string, lesson: LessonChoice, siblings: readonly LessonChoice[] = []) => {
    // Selection changes lesson.time/start/teacher, but not availability for any
    // other grid cell. Exclude those fields and the active lesson from the key so
    // clicking a slot reuses the complete availability grid.
    const key = JSON.stringify({
      day, time, id: lesson.id, instrument: lesson.instrument, duration: lesson.duration,
      serviceId: lesson.serviceId, studentId: lesson.studentId, frequency: lesson.frequency,
      siblings: siblings.filter(item => item.id !== lesson.id).map(item => [item.id, item.start, item.time, item.duration, item.teacher, item.studentId, item.frequency]),
    })
    const cached = cache.get(key)
    if (cached) return cached
    if (cache.size > 1000) cache.clear()
    const value = nativeAvailability(school, day, time, lesson, siblings)
    cache.set(key, value)
    return value
  }
}

/** Advisory picker only. SQL revalidates every recurrence at preview/apply. */
export function nativeAvailability(school: NativeSchool, day: string, time: string, lesson: LessonChoice, siblings: readonly LessonChoice[] = []) {
  if (!date(day) || day < school.starts_on || day > school.through_date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return []
  const start = clockMinutes(time), duration = Number(lesson.duration), end = start + duration, weekday = (new Date(day).getUTCDay() + 6) % 7
  // Native lesson starts are 00 or 30, never a quarter-hour.
  if (start % 30 !== 0 || !Number.isFinite(duration) || duration < 5) return []
  if (start + duration >= 1440) return []
  const rooms = school.rooms.filter(room => roomFitsService(room, lesson.serviceId || ''))
  if (!rooms.length) return []
  return school.teachers.filter(t => {
    if (!t.instruments.includes(lesson.instrument)) return false
    try {
      let blocks = JSON.parse(t.values.availability || '[]')
      const weeks = JSON.parse(t.values.availabilityWeeks || '[]').filter((w: { week: string }) => w.week <= day).sort((a: { week: string }, b: { week: string }) => b.week.localeCompare(a.week))
      if (weeks.length) blocks = weeks[0].blocks
      const override = JSON.parse(t.values.availabilityOverrides || '[]').find((o: { date: string }) => o.date === day)
      if (override) blocks = override.blocks
      if (!blocks.some((b: { day?: number; from: number; to: number }) => (b.day ?? weekday) === weekday && b.from <= start && b.to >= end)) return false
      if (JSON.parse(t.values.timeOff || '[]').some((b: { start: string; end: string; allDay: boolean; from: number; to: number }) => day >= b.start && day <= b.end && (b.allDay || start < b.to && b.from < end))) return false
      const wall = `${day}T${time}:00`, until = `${day}T${endClock(time, duration)}:00`
      if (school.blocks.some(b => b.teacher_person_id === t.id && wall < b.end && b.start < until)) return false
      if (school.occurrences.some(o => (o.teacher_id === t.id || o.person_id === lesson.studentId) && wall < new Date(Date.parse(`${o.wall_start}Z`) + o.duration * 60000).toISOString().slice(0, 19) && o.wall_start < until)) return false
      const groupPeer = (sibling: LessonChoice) => lesson.service !== 'Private' && sibling.service !== 'Private' && sibling.serviceId === lesson.serviceId && sibling.teacher === lesson.teacher && sibling.time === lesson.time && sibling.start === lesson.start && sibling.duration === lesson.duration
      if (siblings.some(l => l.id !== lesson.id && !groupPeer(l) && l.start && (l.start === day || l.frequency === 'Monthly subscription' && l.start <= day && new Date(l.start).getUTCDay() === new Date(day).getUTCDay()) && (l.teacher === t.name || l.studentId === lesson.studentId) && start < clockMinutes(l.time) + Number(l.duration) && clockMinutes(l.time) < end)) return false
      // Any compatible room that is free for the whole series keeps this
      // teacher/time available. The proposal assigns the best one before preview.
      const seriesLesson = { ...lesson, start: day }
      return rooms.some(room => lessonDays(school, seriesLesson).every(date => roomFreeOn(school, room, date, time, duration)))
    } catch { return false }
  })


}
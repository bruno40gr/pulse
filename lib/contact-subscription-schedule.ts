import { validOperationalSeries, type OperationalSeries } from '@/lib/operational-calendar-view'

export type SubscriptionSchedule = {
  enrollment_id: string
  series_id: string
  revision: number
  timezone: string
  through_date: string
  segments: { effective_from: string; weekday: number; time: string; duration: number; teacher_id: string; teacher: string | null; location: string; room: string }[]
  upcoming: { date: string; time: string; duration: number; teacher_id: string; teacher: string | null; location: string; room: string; exception: boolean }[]
  cancelled_occurrences: number
  cancel_from: string | null
}
export type SubscriptionSchedules = { can_manage: boolean; schedules: SubscriptionSchedule[] }
export const subscriptionScheduleEvent = 'pulse:subscription-schedule-changed'

/** Native schedule projection only; never rewrite enrollment terms or flatten exceptions. */
export function contactSubscriptionSchedule(enrollmentId: string, series: OperationalSeries, teachers: ReadonlyMap<string, string>, now = new Date()): SubscriptionSchedule {
  if (!validOperationalSeries(series)) throw new Error('Invalid operational schedule')
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: series.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  return {
    enrollment_id: enrollmentId, series_id: series.id, revision: series.revision, timezone: series.timezone, through_date: series.through_date,
    segments: [...series.segments].sort((a, b) => a.effective_from.localeCompare(b.effective_from)).map(s => ({ effective_from: s.effective_from, weekday: s.weekday, time: s.lesson_time.slice(0, 5), duration: s.duration_minutes, teacher_id: s.teacher_person_id, teacher: teachers.get(s.teacher_person_id) || null, location: s.location, room: s.room })),
    upcoming: series.occurrences.filter(o => o.status === 'confirmed' && o.wall_start.slice(0, 10) >= today).sort((a, b) => a.wall_start.localeCompare(b.wall_start)).slice(0, 6).map(o => ({ date: o.wall_start.slice(0, 10), time: o.wall_start.slice(11, 16), duration: o.duration_minutes, teacher_id: o.teacher_person_id, teacher: teachers.get(o.teacher_person_id) || null, location: o.location, room: o.room, exception: o.is_exception })),
    cancelled_occurrences: series.occurrences.filter(o => o.status === 'cancelled').length, cancel_from: series.cancel_from || null,
  }
}

/** Runtime response guard before a card offers an operational write surface. */
export function validSubscriptionSchedules(value: unknown): value is SubscriptionSchedules {
  if (!value || typeof value !== 'object') return false
  const body = value as SubscriptionSchedules
  const uuid = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s)
  const date = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
  const time = (s: unknown) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
  const slot = (s: SubscriptionSchedule['upcoming'][number] | SubscriptionSchedule['segments'][number]) => Boolean(s) && time(s.time) && Number.isInteger(s.duration) && s.duration > 0 && s.duration <= 720 && uuid(s.teacher_id) && (s.teacher === null || typeof s.teacher === 'string') && typeof s.location === 'string' && typeof s.room === 'string'
  return typeof body.can_manage === 'boolean' && Array.isArray(body.schedules) && body.schedules.length <= 100 && new Set(body.schedules.map(s => s?.enrollment_id)).size === body.schedules.length && body.schedules.every(s => {
    if (!s || !uuid(s.enrollment_id) || !uuid(s.series_id) || !Number.isSafeInteger(s.revision) || s.revision < 0 || !date(s.through_date) || typeof s.timezone !== 'string' || !Number.isInteger(s.cancelled_occurrences) || s.cancelled_occurrences < 0 || (s.cancel_from !== null && (typeof s.cancel_from !== 'string' || s.cancel_from.length !== 19 || !date(s.cancel_from.slice(0, 10)) || s.cancel_from[10] !== 'T' || !time(s.cancel_from.slice(11, 16)) || !s.cancel_from.endsWith(':00')))) return false
    try { new Intl.DateTimeFormat('en', { timeZone: s.timezone }).format() } catch { return false }
    return Array.isArray(s.segments) && s.segments.length > 0 && s.segments.length <= 400 && s.segments.every(v => slot(v) && date(v.effective_from) && Number.isInteger(v.weekday) && v.weekday >= 0 && v.weekday <= 6) && Array.isArray(s.upcoming) && s.upcoming.length <= 6 && s.upcoming.every(v => slot(v) && date(v.date) && typeof v.exception === 'boolean')
  })
}
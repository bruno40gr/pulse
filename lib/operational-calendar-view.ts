/** Browser-safe operational view contract; no server secrets or crypto imports. */
export type OperationalSlot = { weekday: number; lesson_time: string; duration_minutes: number; teacher_person_id: string; location: string; room: string; effective_from: string }
export type OperationalOccurrence = { id?: string; original_date: string; wall_start: string; duration_minutes: number; teacher_person_id: string; location: string; room: string; status: 'confirmed' | 'cancelled'; is_exception: boolean }
export type OperationalSeries = {
  cancel_from?: string | null
  lifecycle_review?: boolean
  id: string; revision: number; timezone: string; starts_on: string; through_date: string
  source_subscription_id: string; source_client_id: string; source_staff_id: string; proposal_sha256: string
  segments: OperationalSlot[]; occurrences: OperationalOccurrence[]
  latest_change?: { id: string; scope: string; actor_membership_id: string; changed_at: string; reason: string; after_revision: number } | null
}
export type OperationalDirectory = Pick<OperationalSeries, 'id' | 'source_subscription_id' | 'source_client_id' | 'timezone' | 'starts_on' | 'through_date'>[]
const record = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const date = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)
export function validOperationalSeries(value: unknown, preview = false): value is OperationalSeries {
  const wallTime = (v: unknown) => typeof v === 'string' && v.length === 19 && v[10] === 'T' && date(v.slice(0, 10)) && /^([01]\d|2[0-3]):[0-5]\d:00$/.test(v.slice(11))
  if (!record(value) || (value.cancel_from != null && !wallTime(value.cancel_from)) || (value.lifecycle_review !== undefined && typeof value.lifecycle_review !== 'boolean')) return false
  if (!record(value) || !uuid(value.id) || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !date(value.starts_on) || !date(value.through_date) || value.through_date < value.starts_on || typeof value.timezone !== 'string' || !['source_subscription_id', 'source_client_id', 'source_staff_id', 'proposal_sha256'].every(k => typeof value[k] === 'string' && Boolean(value[k]))) return false
  try { new Intl.DateTimeFormat('en', { timeZone: value.timezone }).format() } catch { return false }
  const resource = (v: Record<string, unknown>) => Number.isInteger(v.duration_minutes) && Number(v.duration_minutes) > 0 && Number(v.duration_minutes) <= 720 && uuid(v.teacher_person_id) && typeof v.location === 'string' && Boolean(v.location.trim()) && typeof v.room === 'string' && Boolean(v.room.trim())
  if (!Array.isArray(value.segments) || !value.segments.length || value.segments.length > 400 || !value.segments.every(v => record(v) && resource(v) && date(v.effective_from) && Number.isInteger(v.weekday) && Number(v.weekday) >= 0 && Number(v.weekday) <= 6 && typeof v.lesson_time === 'string' && /^([01]\d|2[0-3]):[0-5]\d:00$/.test(v.lesson_time))) return false
  if (!Array.isArray(value.occurrences) || value.occurrences.length > 1000 || !value.occurrences.every(v => record(v) && resource(v) && (preview || uuid(v.id)) && date(v.original_date) && v.original_date >= value.starts_on! && v.original_date <= value.through_date! && typeof v.wall_start === 'string' && /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:00$/.test(v.wall_start) && date(v.wall_start.slice(0, 10)) && v.wall_start.slice(0, 10) >= value.starts_on! && v.wall_start.slice(0, 10) <= value.through_date! && Number(v.wall_start.slice(11,13)) * 60 + Number(v.wall_start.slice(14,16)) + Number(v.duration_minutes) < 1440 && typeof v.is_exception === 'boolean' && ['confirmed','cancelled'].includes(String(v.status)))) return false
  if (new Set(value.occurrences.map(v => v.original_date)).size !== value.occurrences.length) return false
  return value.latest_change == null || (record(value.latest_change) && uuid(value.latest_change.id) && uuid(value.latest_change.actor_membership_id) && typeof value.latest_change.reason === 'string' && typeof value.latest_change.changed_at === 'string' && Number.isFinite(Date.parse(value.latest_change.changed_at)) && value.latest_change.after_revision === value.revision)
}
export function occurrenceChanges(before: OperationalSeries, after: OperationalSeries) {
  const key = (v: OperationalOccurrence) => JSON.stringify([v.wall_start, v.duration_minutes, v.teacher_person_id, v.location, v.room, v.status, v.is_exception])
  const old = new Map(before.occurrences.map(o => [o.original_date, o]))
  const next = new Map(after.occurrences.map(o => [o.original_date, o]))
  return [...new Set([...old.keys(), ...next.keys()])].sort().flatMap(date => {
    const a = old.get(date), b = next.get(date)
    return a && b && key(a) === key(b) ? [] : [{ date, before: a, after: b }]
  })
}
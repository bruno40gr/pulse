import type { CalendarCorrection } from '@/lib/operational-calendar-correction'
import { validOperationalSeries, type OperationalSeries } from '@/lib/operational-calendar-view'

export type CalendarProvision = {
  enrollment_id: string; series_id: string; settings_revision: number; reason: string
  starts_on: string; through_date: string; weekday: number; lesson_time: string
  duration_minutes: number; teacher_person_id: string; location_id: string; room_id: string
  service_id: string; required_people: number
}
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)
const date = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v
const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max
export function calendarProvision(value: unknown): CalendarProvision | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const p = value as CalendarProvision
  if (Object.keys(p).sort().join(',') !== 'duration_minutes,enrollment_id,lesson_time,location_id,reason,required_people,room_id,series_id,service_id,settings_revision,starts_on,teacher_person_id,through_date,weekday' || !uuid(p.enrollment_id) || !uuid(p.series_id) || !uuid(p.teacher_person_id) || !Number.isSafeInteger(p.settings_revision) || p.settings_revision < 0 || !text(p.reason, 2000) || !date(p.starts_on) || !date(p.through_date) || p.through_date < p.starts_on || Date.parse(p.through_date) - Date.parse(p.starts_on) > 366 * 86400000 || !Number.isInteger(p.weekday) || p.weekday < 0 || p.weekday > 6 || typeof p.lesson_time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d:00$/.test(p.lesson_time) || !Number.isInteger(p.duration_minutes) || p.duration_minutes < 1 || p.duration_minutes > 720 || !Number.isInteger(p.required_people) || p.required_people < 2 || p.required_people > 999999 || !text(p.location_id, 200) || !text(p.room_id, 200) || !text(p.service_id, 200)) return null
  if (Number(p.lesson_time.slice(0, 2)) * 60 + Number(p.lesson_time.slice(3, 5)) + p.duration_minutes >= 1440) return null
  return p
}

/** Domain-separated envelope reusing the existing expiring, identity-bound
 * signer. A correction token cannot authorize a provisioning proposal. */
export function provisionApproval(personId: string, proposal: CalendarProvision): CalendarCorrection {
  return { series_id: proposal.series_id, revision: proposal.settings_revision, reason: proposal.reason, scope: 'series_from_date', patch: { domain: 'operational-provision-v1', person_id: personId, proposal } }
}
export function validProvisionResult(value: unknown, proposal: CalendarProvision, preview: boolean): value is { series: OperationalSeries; settings_revision: number; version?: number; fingerprint?: string } {
  if (!value || typeof value !== 'object') return false
  const v = value as { series: OperationalSeries; settings_revision: number; version?: number; fingerprint?: string }
  if (!validOperationalSeries(v.series, preview) || v.series.id !== proposal.series_id || v.series.revision !== 0 || v.series.starts_on !== proposal.starts_on || v.series.through_date !== proposal.through_date || v.series.segments.length !== 1 || v.settings_revision !== proposal.settings_revision + 1 || (preview && (v.version !== 1 || typeof v.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(v.fingerprint)))) return false
  const segment = v.series.segments[0]
  if (segment.effective_from !== proposal.starts_on || segment.weekday !== proposal.weekday || segment.lesson_time !== proposal.lesson_time || segment.teacher_person_id !== proposal.teacher_person_id || segment.duration_minutes !== proposal.duration_minutes || v.series.cancel_from || v.series.latest_change) return false
  const expected: string[] = []
  for (let t = Date.parse(proposal.starts_on); t <= Date.parse(proposal.through_date); t += 86400000) { const d = new Date(t); if (d.getUTCDay() === proposal.weekday) expected.push(d.toISOString().slice(0, 10)) }
  const occurrences = [...v.series.occurrences].sort((a, b) => a.original_date.localeCompare(b.original_date))
  return expected.length > 0 && occurrences.length === expected.length && occurrences.every((o, i) => o.original_date === expected[i] && o.wall_start === `${expected[i]}T${proposal.lesson_time}` && o.teacher_person_id === proposal.teacher_person_id && o.duration_minutes === proposal.duration_minutes && o.location === segment.location && o.room === segment.room && o.status === 'confirmed' && !o.is_exception)
}
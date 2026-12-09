/** Validation for an admin duty assignment, kept pure so it can be tested without a database. */
import { DUTY_STEP, minimumDutyMinutes } from '@/lib/admin-duty-day'

export type AssignmentInput = {
  dutyId: string
  dutyName: string
  personId: string
  locationId: string
  date: string
  startsAt: string
  durationMinutes: number
  repeat: 'once' | 'weekly'
  throughDate?: string
  includeTenMinuteBreak?: boolean
  notes?: string
  reason: string
}
export type ParsedAssignment = { ok: true; value: AssignmentInput & { throughDate: string } } | { ok: false; error: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CLOCK = /^([01]\d|2[0-3]):[0-5]0$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
export const validDutyDate = (value: unknown): value is string => typeof value === 'string' && DAY.test(value) && Number.isFinite(Date.parse(value)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export function dutyScheduleError(dutyId: string, startsAt: string, duration: number) {
  if (!CLOCK.test(startsAt)) return 'Choose a start time in 10-minute steps.'
  if (!Number.isInteger(duration) || duration < DUTY_STEP || duration > 960 || duration % DUTY_STEP !== 0) return 'Choose a duration in 10-minute steps, up to 16 hours.'
  if (duration < minimumDutyMinutes(dutyId)) return 'Only break coverage can be shorter than 30 minutes.'
  const start = Number(startsAt.slice(0, 2)) * 60 + Number(startsAt.slice(3, 5))
  return start < 360 || start + duration > 1320 ? 'Duties must start after 06:00 and finish by 22:00.' : null
}

export function dutyRepeatSchedule(date: string, scope: 'future' | 'occurrence', existing?: { repeat: string; through_date: string }) {
  if (scope === 'occurrence') return { repeat: 'once', throughDate: date } as const
  return { repeat: 'weekly', throughDate: existing?.repeat === 'weekly' ? existing.through_date : addDays(date, 364) } as const
}

/** Mirrors the database's own limits, so a rejection is a sentence rather than a constraint name. */
export function parseAssignment(body: unknown): ParsedAssignment {
  const value = body as Partial<AssignmentInput> | null
  if (!value || typeof value !== 'object') return { ok: false, error: 'Send an assignment.' }
  if (typeof value.dutyId !== 'string' || !value.dutyId) return { ok: false, error: 'Choose a duty.' }
  if (typeof value.dutyName !== 'string' || !value.dutyName.trim()) return { ok: false, error: 'Choose a duty.' }
  if (typeof value.personId !== 'string' || !UUID.test(value.personId)) return { ok: false, error: 'Choose a staff member.' }
  if (!validDutyDate(value.date)) return { ok: false, error: 'Choose a valid date.' }
  if (typeof value.startsAt !== 'string') return { ok: false, error: 'Choose a start time.' }
  const duration = Number(value.durationMinutes)
  const scheduleError = dutyScheduleError(value.dutyId, value.startsAt, duration)
  if (scheduleError) return { ok: false, error: scheduleError }
  if (value.repeat !== 'once' && value.repeat !== 'weekly') return { ok: false, error: 'Choose whether this repeats.' }
  const through = value.repeat === 'weekly' ? (value.throughDate ?? dutyRepeatSchedule(value.date, 'future').throughDate) : value.date
  if (!validDutyDate(through)) return { ok: false, error: 'Choose a valid end date.' }
  if (through < value.date) return { ok: false, error: 'The end date cannot be before the start date.' }
  if (through > addDays(value.date, 364)) return { ok: false, error: 'A weekly duty can run for at most a year.' }
  if (typeof value.reason !== 'string' || !value.reason.trim() || value.reason.trim().length > 2000) return { ok: false, error: 'Say why this duty is being scheduled.' }
  const notes = typeof value.notes === 'string' ? value.notes.trim() : ''
  if (notes.length > 2000) return { ok: false, error: 'Notes are too long.' }
  return { ok: true, value: {
    dutyId: value.dutyId, dutyName: value.dutyName.trim(), personId: value.personId,
    locationId: typeof value.locationId === 'string' ? value.locationId : '',
    date: value.date, startsAt: value.startsAt, durationMinutes: duration, repeat: value.repeat, throughDate: through,
    includeTenMinuteBreak: Boolean(value.includeTenMinuteBreak), notes, reason: value.reason.trim(),
  } }
}

/** Every date the duty lands on, from the start date through the end date. */
export function occurrenceDates(date: string, throughDate: string, repeat: 'once' | 'weekly'): string[] {
  const dates: string[] = []
  for (let day = date; day <= throughDate; day = addDays(day, repeat === 'weekly' ? 7 : 3650)) {
    dates.push(day)
    if (repeat === 'once') break
  }
  return dates
}

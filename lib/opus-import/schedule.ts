import { supabaseAdmin } from '@/lib/supabase/admin'

export type ImportScheduleFrequency = 'interval' | 'daily' | 'twice_daily' | 'custom'

export type ImportSchedule = {
  enabled: boolean
  frequency: ImportScheduleFrequency
  intervalHours: number | null
  times: string[]
  timezone: string
  /** Apply safe rows without a human. Rows needing a decision are never applied. */
  autoApply: boolean
}

export const DEFAULT_IMPORT_SCHEDULE: ImportSchedule = {
  enabled: false,
  frequency: 'twice_daily',
  intervalHours: null,
  times: ['14:05', '21:05'],
  timezone: 'America/Los_Angeles',
  autoApply: false,
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

function validTimezone(value: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }).format() ; return true } catch { return false }
}

export function normalizeImportSchedule(input: unknown): ImportSchedule | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const value = input as Record<string, unknown>
  const frequency = value.frequency
  if (frequency !== 'interval' && frequency !== 'daily' && frequency !== 'twice_daily' && frequency !== 'custom') return null
  const enabled = value.enabled === true
  const timezone = typeof value.timezone === 'string' && validTimezone(value.timezone) ? value.timezone : DEFAULT_IMPORT_SCHEDULE.timezone
  const intervalHours = Number.isInteger(value.interval_hours)
    ? Number(value.interval_hours)
    : Number.isInteger(value.intervalHours) ? Number(value.intervalHours) : null
  if (frequency === 'interval' && (!intervalHours || intervalHours < 1 || intervalHours > 24)) return null
  const source = Array.isArray(value.times) ? value.times : []
  const times = [...new Set(source.filter((item): item is string => typeof item === 'string' && TIME.test(item)))].sort()
  if (!times.length || times.length > 4) return null
  if (frequency === 'daily' && times.length !== 1) return null
  if (frequency === 'twice_daily' && times.length !== 2) return null
  return {
    enabled,
    frequency,
    intervalHours: frequency === 'interval' ? intervalHours : null,
    times: frequency === 'interval' ? [times[0]] : times,
    timezone,
    autoApply: value.auto_apply === true || value.autoApply === true,
  }
}

export async function loadImportSchedule(tenantId: string): Promise<ImportSchedule> {
  const { data, error } = await supabaseAdmin
    .from('opus_import_schedules')
    .select('enabled, frequency, interval_hours, times, timezone, auto_apply')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw error
  return normalizeImportSchedule(data) || DEFAULT_IMPORT_SCHEDULE
}

export async function saveImportSchedule(tenantId: string, input: unknown): Promise<ImportSchedule> {
  const schedule = normalizeImportSchedule(input)
  if (!schedule) throw new Error('Invalid import schedule.')
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const payload: Record<string, unknown> = {
    tenant_id: tenantId,
    enabled: schedule.enabled,
    frequency: schedule.frequency,
    interval_hours: schedule.intervalHours,
    times: schedule.times,
    timezone: schedule.timezone,
    updated_at: new Date().toISOString(),
  }
  // Omitting the column leaves a configured value alone: editing times or the
  // enable switch must never silently turn unattended apply off.
  if (Object.hasOwn(raw, 'auto_apply') || Object.hasOwn(raw, 'autoApply')) payload.auto_apply = schedule.autoApply
  const { error } = await supabaseAdmin
    .from('opus_import_schedules')
    .upsert(payload, { onConflict: 'tenant_id' })
  if (error) throw error
  return schedule
}

type ZonedPart = { year: number; month: number; day: number; hour: number; minute: number; second: number }

function zonedParts(date: Date, timezone: string): ZonedPart {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(date)
  const get = (type: string) => Number(parts.find(part => part.type === type)?.value || 0)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute'), second: get('second') }
}

function zonedWallToUtc(day: { year: number; month: number; day: number }, time: string, timezone: string): Date {
  const [hour, minute] = time.split(':').map(Number)
  const desired = Date.UTC(day.year, day.month - 1, day.day, hour, minute, 0)
  let guess = desired
  for (let index = 0; index < 4; index += 1) {
    const parts = zonedParts(new Date(guess), timezone)
    const represented = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
    const correction = desired - (represented - guess)
    if (correction === guess) break
    guess = correction
  }
  return new Date(guess)
}

function intervalTimes(schedule: ImportSchedule): string[] {
  const [hour, minute] = (schedule.times[0] || '14:05').split(':').map(Number)
  const interval = schedule.intervalHours || 1
  const times: string[] = []
  for (let candidate = 0; candidate < 24; candidate += 1) {
    if (((candidate - hour) % interval + interval) % interval === 0) times.push(`${String(candidate).padStart(2, '0')}:${String(minute).padStart(2, '0')}`)
  }
  return times
}

/** The most recent local wall-clock run at or before now, converted to UTC.
 * Silence is judged against this: an enabled schedule with no newer upload is late. */
export function previousImportRun(schedule: ImportSchedule, now = new Date()): string | null {
  if (!schedule.enabled) return null
  const localNow = zonedParts(now, schedule.timezone)
  const times = schedule.frequency === 'interval' ? intervalTimes(schedule) : schedule.times
  for (let offset = 0; offset < 8; offset += 1) {
    const day = new Date(Date.UTC(localNow.year, localNow.month - 1, localNow.day - offset))
    const date = { year: day.getUTCFullYear(), month: day.getUTCMonth() + 1, day: day.getUTCDate() }
    const candidates = times
      .map(time => zonedWallToUtc(date, time, schedule.timezone))
      .filter(candidate => candidate.getTime() <= now.getTime())
      .sort((left, right) => right.getTime() - left.getTime())
    if (candidates[0]) return candidates[0].toISOString()
  }
  return null
}

/** Next local wall-clock run, converted to UTC. */
export function nextImportRun(schedule: ImportSchedule, now = new Date()): string | null {
  if (!schedule.enabled) return null
  const localNow = zonedParts(now, schedule.timezone)
  const times = schedule.frequency === 'interval' ? intervalTimes(schedule) : schedule.times
  for (let offset = 0; offset < 8; offset += 1) {
    const day = new Date(Date.UTC(localNow.year, localNow.month - 1, localNow.day + offset))
    const date = { year: day.getUTCFullYear(), month: day.getUTCMonth() + 1, day: day.getUTCDate() }
    const candidates = times.map(time => zonedWallToUtc(date, time, schedule.timezone)).filter(candidate => candidate.getTime() > now.getTime()).sort((left, right) => left.getTime() - right.getTime())
    if (candidates[0]) return candidates[0].toISOString()
  }
  return null
}

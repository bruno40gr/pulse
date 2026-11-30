import { validateTeacherExceptions } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { readCatalogueSettings } from '@/beta-source/lib/academy-catalogue-settings'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim())
const date = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
type Block = { day: number; from: number; to: number }
function blocks(value: unknown): value is Block[] {
  return Array.isArray(value) && value.length <= 200 && value.every(b => record(b) && Number.isInteger(b.day) && Number(b.day) >= 0 && Number(b.day) <= 6 && Number.isInteger(b.from) && Number.isInteger(b.to) && Number(b.from) >= 360 && Number(b.to) <= 1320 && Number(b.from) < Number(b.to)) && !value.some((b, i) => value.some((other, j) => i !== j && b.day === other.day && b.from < other.to && other.from < b.to))
}
type Issue = { code: string; record_id?: string }
type Room = { id: string; location_id: string; name: string; capacity: number | null; service_ids: string[]; all_services: boolean }
type Teacher = { id: string; name: string; availability: Block[] | null; availability_weeks: unknown[]; date_overrides: unknown[]; time_off: unknown[]; identity_verified: false }

/** Read-only projection of saved onboarding. Never seed, infer identity or certify booking readiness. */
export function operationalSchoolSettings(state: unknown, revision: number) {
  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('Invalid school revision')
  if (state != null && (!record(state) || !record(state.snapshot) || !record(state.snapshot.data) || !record(state.setup) || state.snapshot.data.demoSchool !== false)) throw new Error('Live school settings unavailable')
  const setup = record(state) && record(state.setup) ? state.setup : {}
  const issues: Issue[] = []
  const rows = (key: string): Record<string, unknown>[] => {
    const value = setup[key]
    if (!Array.isArray(value) || value.length > 1000 || value.some(v => !record(v) || !text(v.id) || !record(v.values))) {
      issues.push({ code: `${key}_not_configured` }); return []
    }
    if (new Set(value.map(v => v.id)).size !== value.length) throw new Error('Ambiguous school settings')
    return value
  }
  const schools = rows('school')
  if (schools.length > 1) throw new Error('Ambiguous school settings')
  const catalogue = readCatalogueSettings(setup as Record<string, SetupRecord[]>)
  const levels = ['level1', 'level2', 'level3', 'level4', 'level5'].flatMap(id => {
    const name = (schools[0]?.values as Record<string, unknown> | undefined)?.[id]
    if (name !== undefined && typeof name !== 'string') throw new Error('Invalid school level')
    return typeof name === 'string' && name.trim() ? [{ id, name, enabled: !catalogue || catalogue.enabledLevels.includes(id) }] : []
  })
  const services = rows('services').map(row => {
    const values = row.values as Record<string, unknown>
    if (!text(values.name) || typeof values.durations !== 'string') throw new Error('Invalid saved service')
    const durations = values.durations.split(',').map(value => Number(value.trim()))
    if (!durations.length || durations.some(value => !Number.isInteger(value) || value < 5 || value > 480) || new Set(durations).size !== durations.length) throw new Error('Invalid saved lesson lengths')
    return { id: String(row.id), name: values.name, durations }
  })
  let timezone: string | null = null
  if (schools.length === 1) {
    const candidate = (schools[0].values as Record<string, unknown>).timezone
    if (text(candidate) && candidate.includes('/')) {
      try { new Intl.DateTimeFormat('en', { timeZone: candidate }).format(); timezone = candidate } catch { /* Missing/invalid zone stays unconfigured. */ }
    }
  }
  if (!timezone) issues.push({ code: 'timezone_not_configured' })
  const rooms: Room[] = []
  for (const location of rows('locations')) {
    if (!Array.isArray(location.rooms) || !location.rooms.length) { issues.push({ code: 'rooms_not_configured', record_id: String(location.id) }); continue }
    for (const room of location.rooms) {
      if (!record(room) || !text(room.id) || !text(room.name)) throw new Error('Invalid school room')
      const capacity = typeof room.capacity === 'string' && /^[1-9]\d*$/.test(room.capacity) && Number.isSafeInteger(Number(room.capacity)) ? Number(room.capacity) : null
      if (capacity === null) issues.push({ code: 'room_capacity_not_configured', record_id: room.id })
      const validServices = Array.isArray(room.serviceIds) && room.serviceIds.every(text)
      if (!validServices || (room.allServices !== undefined && typeof room.allServices !== 'boolean')) throw new Error('Invalid room service configuration')
      rooms.push({ id: room.id, location_id: String(location.id), name: room.name, capacity, service_ids: [...room.serviceIds as string[]], all_services: room.allServices === true })
    }
  }
  if (!rooms.length) issues.push({ code: 'rooms_not_configured' })
  if (new Set(rooms.map(r => `${r.location_id}\u0000${r.id}`)).size !== rooms.length) throw new Error('Ambiguous school room')
  const teachers: Teacher[] = []
  for (const row of rows('teachers')) {
    const values = row.values as Record<string, string>
    const id = String(row.id)
    if (!text(values.name)) throw new Error('Invalid school teacher')
    let availability: Block[] | null = null
    let weeks: unknown[] = [], overrides: unknown[] = [], timeOff: unknown[] = []
    try {
      const base: unknown = JSON.parse(values.availability)
      weeks = JSON.parse(values.availabilityWeeks || '[]')
      overrides = JSON.parse(values.availabilityOverrides || '[]')
      timeOff = JSON.parse(values.timeOff || '[]')
      if (!blocks(base) || validateTeacherExceptions(values) || !Array.isArray(weeks) || !Array.isArray(overrides) || !Array.isArray(timeOff) || weeks.length > 400 || overrides.length > 1000 || timeOff.length > 1000) throw new Error('Invalid availability')
      // The onboarding validator intentionally ignores day on date overrides;
      // validate it here and reject invalid dates before exposing schedule data.
      if (weeks.some(v => !record(v) || !date(v.week) || !blocks(v.blocks)) || overrides.some(v => !record(v) || !date(v.date) || !blocks(v.blocks))) throw new Error('Invalid availability')
      availability = base.map(({ day, from, to }) => ({ day, from, to }))
    } catch {
      weeks = []; overrides = []; timeOff = []
      issues.push({ code: 'staff_availability_not_configured', record_id: id })
    }
    issues.push({ code: 'staff_identity_mapping_unverified', record_id: id })
    // Only scheduling keys are exposed: never bank/contact/profile or arbitrary values.
    teachers.push({ id, name: values.name, availability,
      availability_weeks: weeks.map(v => { const w = v as { week: string; blocks: Block[] }; return { week: w.week, blocks: w.blocks.map(({ day, from, to }) => ({ day, from, to })) } }),
      date_overrides: overrides.map(v => { const o = v as { date: string; blocks: Block[] }; return { date: o.date, blocks: o.blocks.map(({ day, from, to }) => ({ day, from, to })) } }),
      time_off: timeOff.map(v => { const o = v as { start: string; end: string; allDay: boolean; from: number; to: number }; return { start: o.start, end: o.end, allDay: o.allDay, ...(o.allDay ? {} : { from: o.from, to: o.to }) } }), identity_verified: false })
  }
  if (!teachers.length) issues.push({ code: 'staff_not_configured' })
  return { source: 'school_onboarding' as const, revision, configured: state != null, timezone, services, levels, rooms, teachers, issues, booking_ready: false as const }
}
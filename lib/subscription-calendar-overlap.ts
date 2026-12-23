import { validOperationalSeries, type OperationalSeries } from '@/lib/operational-calendar-view'

type CalendarEntry = { tenant: string; student: string; enrollment: string; series: OperationalSeries }
type Change = Omit<CalendarEntry, 'series'> & {
  seriesId: string; revision: number; teacher: string; effectiveFrom: string; minutes: number
}

/** Compare only supplied internal bookings. No assertion of coverage, availability or billing authority. */
export function subscriptionCalendarOverlap(entries: readonly CalendarEntry[], change: Change): boolean | null {
  const { tenant, student, enrollment, seriesId, revision, teacher, effectiveFrom, minutes } = change
  const matches = entries.filter(entry => entry.enrollment === enrollment)
  const target = matches[0]?.series
  if (!tenant || !student || !enrollment || matches.length !== 1 || matches[0].student !== student ||
    !validOperationalSeries(target) || target.id !== seriesId || target.revision !== revision ||
    target.lifecycle_review || target.cancel_from || !Number.isInteger(minutes) || minutes < 1 || minutes > 720 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) || !Number.isFinite(Date.parse(effectiveFrom)) ||
    new Date(effectiveFrom).toISOString().slice(0, 10) !== effectiveFrom ||
    effectiveFrom < target.starts_on || effectiveFrom > target.through_date) return null

  const seen = new Set<string>()
  const days = new Map<string, { start: number; end: number; resources: string[]; changed: boolean }[]>()
  let affected = false
  for (const entry of entries) {
    const { series } = entry
    if (entry.tenant !== tenant || !entry.student || !validOperationalSeries(series) ||
      series.timezone !== target.timezone || seen.has(series.id)) return null
    seen.add(series.id)
    for (const slot of series.occurrences) {
      if (!slot.id || seen.has(slot.id)) return null
      seen.add(slot.id)
      if (slot.status === 'cancelled') continue
      const day = slot.wall_start.slice(0, 10)
      const changed = series.id === seriesId && day >= effectiveFrom
      if (series.id === seriesId && changed !== (slot.original_date >= effectiveFrom)) return null
      if (changed && (slot.teacher_person_id !== teacher || slot.is_exception)) return null
      const start = Number(slot.wall_start.slice(11, 13)) * 60 + Number(slot.wall_start.slice(14, 16))
      const end = start + (changed ? minutes : slot.duration_minutes)
      if (end >= 1440) return null
      const resources = [`student:${entry.student}`, `teacher:${slot.teacher_person_id}`, JSON.stringify([slot.location, slot.room])]
      const bookings = days.get(day) ?? []
      bookings.push({ start, end, resources, changed })
      days.set(day, bookings)
      affected ||= changed
    }
  }
  if (!affected) return null
  for (const bookings of days.values()) {
    for (const proposed of bookings) {
      if (proposed.changed && bookings.some(other => other !== proposed && other.start < proposed.end &&
        proposed.start < other.end && other.resources.some(key => proposed.resources.includes(key)))) return true
    }
  }
  return false
}
import type { SupabaseClient } from '@supabase/supabase-js'
import { dayBreaks, breakPreferenceOf, type BreakPreference } from '@/lib/break-rules'
import { dutyCoverage, dutyWindow, freeWindows, type CoverageStaff, type Interval, type Verdict } from '@/lib/admin-duty-coverage'
import { parseAcademyHours, teacherAvailabilityForDate, teacherDayIndex, type TeacherAvailability, type TeacherDateOverride, type TeacherTimeOff, type TeacherWeekSchedule, teacherWeekAvailability } from '@/lib/school-setup-content'

/** `break` is a break the law requires: it is reserved, so nothing can be booked over it. */
export type DayBlock = {
  kind: 'lesson' | 'duty' | 'break'
  from: number
  to: number
  label: string
  priority?: 'yield' | 'hold'
  conflict?: boolean
  /** Present on a duty: what the editor needs to change or cancel this exact series. */
  assignmentId?: string
  revision?: number
  notes?: string
  repeat?: string
  dutyId?: string
}
/** `windows` is the teacher's own availability for the day: when they arrive and when they leave. */
export type StaffDay = { id: string; name: string; locationIds: string[]; windows: Interval[]; blocks: DayBlock[]; gaps: Interval[] }

export type DutyColumn = {
  id: string
  name: string
  /** Every block of this duty in the day, whoever covers it, in time order. */
  blocks: (DayBlock & { personName: string; personId: string })[]
  /** Minutes covered, so a column can say how much of the day it actually holds. */
  covered: number
}

/**
 * What is genuinely still free: the gaps, less anything already staged in them. Without this a gap keeps
 * offering "Add duty" underneath a placement, and the click has nowhere to put the new duty.
 */
export function freeRanges(gaps: readonly Interval[], taken: readonly Interval[], step = 10) {
  return gaps.flatMap(gap => {
    let open: Interval[] = [{ from: gap.from, to: gap.to }]
    for (const block of taken) {
      open = open.flatMap(item => item.to <= block.from || item.from >= block.to ? [item]
        : [...(block.from > item.from ? [{ from: item.from, to: block.from }] : []), ...(block.to < item.to ? [{ from: block.to, to: item.to }] : [])])
    }
    return open.filter(item => item.to - item.from >= step)
  })
}

export const DUTY_STEP = 10
export const MAX_DUTY_MINUTES = 720
export const BREAK_COVERAGE_DUTY_ID = 'duty-cover-break'
export const minimumDutyMinutes = (dutyId: string) => dutyId === BREAK_COVERAGE_DUTY_ID ? DUTY_STEP : 30

/** Snap inward: touching a booking is fine, taking even one minute of it is not. */
export function dutyGridRange(range: Interval): Interval {
  return { from: Math.ceil(range.from / DUTY_STEP) * DUTY_STEP, to: Math.floor(range.to / DUTY_STEP) * DUTY_STEP }
}

export function dutyTimeChoices(slot: Interval, from: number, minimum = DUTY_STEP) {
  const grid = dutyGridRange(slot)
  const times = (start: number, end: number) =>
    Array.from({ length: Math.max(0, Math.floor((end - start) / DUTY_STEP) + 1) }, (_, index) => start + index * DUTY_STEP)
  return {
    starts: times(grid.from, grid.to - minimum),
    ends: from % DUTY_STEP === 0 && from >= grid.from
      ? times(from + minimum, Math.min(grid.to, from + MAX_DUTY_MINUTES)) : [],
  }
}

/** A draft may use its original interval, minus other placements. After a move, the destination is its new interval. */
export function draftDutySlot(draft: Interval & { slot: Interval }, gaps: readonly Interval[], others: readonly Interval[]) {
  const bounds = gaps.map(gap => ({ from: Math.max(gap.from, draft.slot.from), to: Math.min(gap.to, draft.slot.to) }))
  return freeRanges(bounds, others, DUTY_STEP).map(dutyGridRange)
    .find(range => range.from <= draft.from && range.to >= draft.to)
}

/**
 * Where a new duty starts in a gap, and how much of the gap it takes: the whole rest of it, in steps of
 * ten minutes. A gap shorter than the step holds nothing. It never refuses a gap for being short — a
 * twenty-minute gap places twenty minutes, a ten-minute gap places ten.
 */
export function placementInGap(taken: readonly Interval[], from: number, to: number, step = DUTY_STEP, minimum = step) {
  for (const gap of freeRanges([{ from, to }], taken, minimum)) {
    const start = Math.ceil(gap.from / step) * step
    const minutes = Math.min(Math.floor(MAX_DUTY_MINUTES / step), Math.floor((gap.to - start) / step)) * step
    if (minutes >= minimum) return { start, minutes }
  }
  return null
}

/** Retain the current time when a different duty fits, otherwise choose the closest valid pair. */
export function fitDutyTimes(slot: Interval, from: number, to: number, dutyId: string) {
  const minimum = minimumDutyMinutes(dutyId)
  const starts = dutyTimeChoices(slot, from, minimum).starts
  if (!starts.length) return null
  const start = starts.includes(from) ? from : starts.reduce((best, next) => Math.abs(next - from) < Math.abs(best - from) ? next : best)
  const ends = dutyTimeChoices(slot, start, minimum).ends
  const end = ends.reduce((best, next) => Math.abs(next - to) < Math.abs(best - to) ? next : best)
  return { from: start, to: end }
}

/**
 * The same day read the other way: one column per duty instead of per person. A duty nobody covers keeps
 * its column with no blocks, because the empty column is the finding — with ten of twelve duties uncovered
 * on a given day, hiding them would hide exactly what this view is for.
 */
export function dutiesByColumn(staff: readonly StaffDay[], duties: readonly { id: string; name: string }[]): DutyColumn[] {
  return duties.map(duty => {
    const blocks = staff
      .flatMap(person => person.blocks
        .filter(block => block.kind === 'duty' && block.dutyId === duty.id)
        .map(block => ({ ...block, personName: person.name, personId: person.id })))
      .sort((a, b) => a.from - b.from)
    return { id: duty.id, name: duty.name, blocks, covered: blocks.reduce((total, block) => total + (block.to - block.from), 0) }
  })
}

export type DutyDay = {
  date: string
  hours: Interval | null
  duties: { id: string; name: string; window: Interval | null; verdicts: Verdict[] }[]
  /** The staff day for the calendar view: lessons, duties, and the gaps between them. */
  staff: StaffDay[]
  /** False when the admin writer/reader has not been granted, so duties could not be read. */
  dutiesReadable: boolean
}

type Record_ = { id: string; values: Record<string, string> }
const parseJson = <T,>(value: string | undefined, fallback: T): T => {
  try { const parsed = JSON.parse(value || ''); return Array.isArray(parsed) ? parsed as T : fallback } catch { return fallback }
}
const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))

/** One day of duty cover, read from what the school already stores: the setup catalogue, staff hours
 * and the calendar's occurrences. Nothing is invented when a piece is missing — it says so instead. */
export async function loadDutyDay({ client, tenantId, date, actor }: {
  client: SupabaseClient
  tenantId: string
  /** The signed-in membership. The admin gateway identifies the caller, so it cannot be anonymous. */
  actor?: string | null
  date: string
}): Promise<DutyDay> {
  const { data: workspace, error } = await client.from('academy_workspaces').select('state').eq('tenant_id', tenantId).maybeSingle()
  if (error) throw new Error('School storage is unavailable.')
  const state = workspace?.state || {}
  const setup = state.setup || {}
  const teachers: Record_[] = Array.isArray(setup.teachers) ? setup.teachers : []
  const locations: Record_[] = Array.isArray(setup.locations) ? setup.locations : []
  const responsibilities: Record_[] = Array.isArray(setup.adminResponsibilities) ? setup.adminResponsibilities : []
  const day = teacherDayIndex(date)
  const locationHours = parseAcademyHours(locations[0]?.values?.hours)
  // The location's state decides which breaks are required; no state means no invented rule.
  const stateCode = locations[0]?.values?.state
  const today = locationHours.find(item => item.day === day)
  const hours: Interval | null = today && !today.closed ? { from: minutes(today.open), to: minutes(today.close) } : null

  const { data: occurrences, error: occurrenceError } = await client
    .from('operational_calendar_occurrences')
    .select('teacher_person_id,wall_start,duration_minutes,status')
    .eq('tenant_id', tenantId)
    .eq('original_date', date)
  if (occurrenceError) throw new Error('The calendar could not be read.')

  // Duties live behind the gateway; when it has not been granted we say so rather than pretend a
  // staff day is empty.
  let assignments: { id: string; revision: number; notes: string; repeat: string; starts_on: string; through_date: string; location_id: string; responsibility_id: string; person_id: string; starts_at: string; duration_minutes: number; responsibility_name: string; priority?: string; occurrences?: { date: string; status: string }[] }[] = []
  let dutiesReadable = true
  try {
    const { data, error } = await client.rpc('operational_admin_gateway', { p_tenant: tenantId, p_actor: actor ?? null, p_auth_source: 'supabase', p_action: 'read' })
    if (error) { if (error.code === '42501' || error.code === 'P0001') dutiesReadable = false; else throw error }
    else assignments = Array.isArray(data?.assignments) ? data.assignments : []
  } catch { dutiesReadable = false }
  const dutyBlocks = (personId: string) => assignments
    .filter(item => item.person_id === personId && (item.occurrences || []).some(day => day.date === date && day.status !== 'cancelled'))
    .map(item => {
      const start = minutes(String(item.starts_at).slice(0, 5))
      return {
        interval: { from: start, to: start + Number(item.duration_minutes) },
        why: item.responsibility_name,
        priority: (item.priority === 'hold' ? 'hold' : 'yield') as 'yield' | 'hold',
        // Everything the editor needs to send an edit back: which assignment, which revision, and what
        // the school wrote on it in Opus.
        assignmentId: item.id,
        revision: Number(item.revision) || 0,
        notes: item.notes || '',
        repeat: item.repeat,
        dutyId: item.responsibility_id,
      }
    })

  type StaffWithDay = CoverageStaff & { locationIds: string[]; lessons: { interval: Interval; why: string }[]; duties: ReturnType<typeof dutyBlocks>; preference: BreakPreference }
  const coverage: StaffWithDay[] = teachers.map(teacher => {
    const values = teacher.values || {}
    const base = parseJson<TeacherAvailability[]>(values.availability, [])
    const weeks = parseJson<TeacherWeekSchedule[]>(values.availabilityWeeks, [])
    const overrides = parseJson<TeacherDateOverride[]>(values.availabilityOverrides, [])
    const timeOff = parseJson<TeacherTimeOff[]>(values.timeOff, [])
    const windows = teacherAvailabilityForDate(teacherWeekAvailability(base, weeks, date), overrides, timeOff, date)
      .map(block => ({ from: block.from, to: block.to }))
    const lessons = (occurrences || [])
      .filter((item: { teacher_person_id: string; status: string }) => item.teacher_person_id === teacher.id && item.status !== 'cancelled')
      .map((item: { wall_start: string; duration_minutes: number }) => {
        const start = minutes(item.wall_start.slice(11, 16))
        return { interval: { from: start, to: start + Number(item.duration_minutes) }, why: 'lesson' }
      })
    const duties = dutyBlocks(teacher.id)
    // A yielding duty keeps its block visible but does not take the time away from a lesson.
    const busy = [...lessons, ...duties.filter(block => block.priority === 'hold')]
    return { id: teacher.id, name: values.name || 'Unnamed staff', dutyIds: parseJson<string[]>(values.adminResponsibilityIds, []), locationIds: parseJson<string[]>(values.locationIds, []), windows, busy, lessons, duties,
      // What this teacher said they want, from the school's rulebook.
      preference: breakPreferenceOf(values) }
  })

  const duties = responsibilities
    .filter(item => item.values?.enabled !== 'No')
    .map(item => {
      const window = dutyWindow(item.values?.name || '', hours)
      return { id: item.id, name: item.values?.name || 'Duty', window, verdicts: window ? dutyCoverage(item.id, window, coverage) : [] }
    })
  const staffDay: StaffDay[] = coverage.map(person => {
    // Their own hours are the shift. Hours they have not set are not invented from the school's hours.
    const shifts = person.windows
    // Admin time counts as work: it is not only teaching that earns a break.
    // Breaks are calculated from booked hours: lessons plus all booked admin time, whatever its
    // priority. Opus recorded the same calculation by hand, one teacher at a time.
    const bookedAdmin = person.duties.map(block => block.interval)
    const work = [...person.lessons.map(block => block.interval), ...bookedAdmin]
    const { breaks } = dayBreaks(shifts, stateCode, person.busy.map(block => block.interval), work, person.preference)
    const blocks: DayBlock[] = [
      ...person.lessons.map(block => ({ kind: 'lesson' as const, from: block.interval.from, to: block.interval.to, label: 'Lesson' })),
      ...person.duties.map(block => ({ kind: 'duty' as const, from: block.interval.from, to: block.interval.to, label: block.why, priority: block.priority,
        assignmentId: block.assignmentId, revision: block.revision, notes: block.notes, repeat: block.repeat, dutyId: block.dutyId })),
      ...breaks.map(item => ({ kind: 'break' as const, from: item.interval.from, to: item.interval.to, label: item.conflict ? `${item.label} (no free time)` : item.label, conflict: item.conflict })),
    ].sort((a, b) => a.from - b.from)
    // A break is time taken out of the day, exactly like a lesson.
    // Gaps also exclude every duty, including a yielding one: a lesson may displace a yield duty when it
    // is booked, but you must never be offered the same minutes again to place a second duty.
    const dutyIntervals = person.duties.map(block => block.interval)
    const taken = [...person.busy.map(block => block.interval), ...breaks.map(item => item.interval), ...dutyIntervals]
    return { id: person.id, name: person.name, locationIds: person.locationIds, windows: shifts, blocks,
      gaps: freeWindows(shifts, taken) }
  })
  return { date, hours, duties, staff: staffDay, dutiesReadable }
}

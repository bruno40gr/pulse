import type { SupabaseClient } from '@supabase/supabase-js'
import { dayBreaks, breakPreferenceOf, type BreakPreference } from '@/lib/break-rules'
import { closingWindow, dutyCoverage, dutyWindow, freeWindows, openingWindow, windowShortlist, type CoverageStaff, type FreedSlot, type Interval, type ShortlistEntry, type Verdict } from '@/lib/admin-duty-coverage'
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
export type StaffDay = {
  id: string
  name: string
  locationIds: string[]
  windows: Interval[]
  blocks: DayBlock[]
  gaps: Interval[]
  phone?: string | null
  email?: string | null
  dutyIds?: string[]
  freedSlots?: FreedSlot[]
}

export type DutyColumn = {
  id: string
  name: string
  /** Every block of this duty in the day, whoever covers it, in time order. */
  blocks: (DayBlock & { personName: string; personId: string })[]
  /** Minutes covered, so a column can say how much of the day it actually holds. */
  covered: number
}

export type OpeningClosingSummary = {
  dutyId: string | null
  dutyName: string
  window: Interval | null
  coveredBy: string[]
  verdicts: ShortlistEntry[]
}

export type FreedSlotNotice = {
  occurrenceId: string
  staffId: string
  staffName: string
  from: number
  to: number
  reason: string
  late: boolean
  cancelledAt: string | null
  phone: string | null
  email: string | null
}

export type EventShortlist = {
  id: string
  name: string
  eventTypeName: string
  locationId: string
  window: Interval
  minimumStaff: number
  verdicts: ShortlistEntry[]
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
  /** At-a-glance opening and closing cover verdicts for the day. */
  opening: OpeningClosingSummary
  closing: OpeningClosingSummary
  /** Slots freed on this date by lesson cancellations, with late-cancellation context. */
  cancellations: FreedSlotNotice[]
  /** Scheduled events on this date with qualified, free staff shortlists. */
  events: EventShortlist[]
}

type Record_ = { id: string; values: Record<string, string> }
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const parseJson = <T,>(value: string | undefined, fallback: T): T => {
  try { const parsed = JSON.parse(value || ''); return Array.isArray(parsed) ? parsed as T : fallback } catch { return fallback }
}
const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))

type ContextCancellation = {
  occurrence_id: string
  teacher_person_id: string
  wall_start: string
  duration_minutes: number
  changed_at?: string | null
  reason?: string | null
  is_late?: boolean
}
type ContextEvent = {
  id: string
  name: string
  event_type_name?: string | null
  location_id?: string | null
  starts_at: string
  duration_minutes: number
  minimum_staff?: number | null
}

function classifyCancellation(rawReason: string | null | undefined, wallStart: string, changedAt: string | null | undefined, rpcIsLate?: boolean): { late: boolean; reason: string } {
  const cleaned = String(rawReason || '').trim()
  const mentionsLate = /\b(late|same[- ]day|short[- ]notice|no[- ]show)\b/i.test(cleaned)
  let within24h = false
  if (changedAt && wallStart) {
    const lessonTs = Date.parse(wallStart.replace(' ', 'T') + (wallStart.includes('Z') || wallStart.includes('+') ? '' : 'Z'))
    const changedTs = Date.parse(changedAt)
    if (Number.isFinite(lessonTs) && Number.isFinite(changedTs)) {
      const hoursBefore = (lessonTs - changedTs) / 3_600_000
      within24h = hoursBefore <= 24
    }
  }
  const late = Boolean(rpcIsLate || mentionsLate || within24h)
  if (late) return { late: true, reason: cleaned && !/^cancelled$/i.test(cleaned) ? `Late cancellation · ${cleaned}` : 'Freed by late cancellation' }
  return { late: false, reason: cleaned && !/^cancelled$/i.test(cleaned) ? `Cancelled lesson · ${cleaned}` : 'Freed by cancelled lesson' }
}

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
    .select('id,teacher_person_id,wall_start,duration_minutes,status,source_evidence')
    .eq('tenant_id', tenantId)
    .eq('original_date', date)
  if (occurrenceError) throw new Error('The calendar could not be read.')

  // Load direct staff contact details (phone/email) from people when linked to a UUID person record.
  const contactById = new Map<string, { phone: string | null; email: string | null }>()
  const uuidTeacherIds = teachers.map(item => item.id).filter(id => UUID_RE.test(id))
  if (uuidTeacherIds.length > 0) {
    try {
      const { data: peopleRows } = await client
        .from('people')
        .select('id,phone,email')
        .eq('tenant_id', tenantId)
        .in('id', uuidTeacherIds)
      if (Array.isArray(peopleRows)) {
        for (const row of peopleRows as { id: string; phone?: string | null; email?: string | null }[]) {
          contactById.set(row.id, { phone: row.phone ?? null, email: row.email ?? null })
        }
      }
    } catch { /* Graceful fallback when people table is absent in offline tests. */ }
  }

  // Duties live behind the gateway; when it has not been granted we say so rather than pretend a
  // staff day is empty.
  let assignments: { id: string; revision: number; notes: string; repeat: string; starts_on: string; through_date: string; location_id: string; responsibility_id: string; person_id: string; starts_at: string; duration_minutes: number; responsibility_name: string; priority?: string; occurrences?: { date: string; status: string }[] }[] = []
  let dutiesReadable = true
  try {
    const { data, error } = await client.rpc('operational_admin_gateway', { p_tenant: tenantId, p_actor: actor ?? null, p_auth_source: 'supabase', p_action: 'read' })
    if (error) { if (error.code === '42501' || error.code === 'P0001') dutiesReadable = false; else throw error }
    else assignments = Array.isArray(data?.assignments) ? data.assignments : []
  } catch { dutiesReadable = false }

  // Read closed-table cancellation metadata and scheduled events on this date through the secure context RPC.
  let contextCancellations: ContextCancellation[] = []
  let contextEvents: ContextEvent[] = []
  try {
    const { data: contextData, error: contextError } = await client.rpc('duty_day_context', {
      p_tenant: tenantId, p_actor: actor ?? null, p_auth_source: 'supabase', p_date: date,
    })
    if (!contextError && contextData && typeof contextData === 'object') {
      if (Array.isArray(contextData.cancellations)) contextCancellations = contextData.cancellations
      if (Array.isArray(contextData.events)) contextEvents = contextData.events
    }
  } catch { /* Graceful fallback to occurrences below. */ }

  const cancellationMetaById = new Map<string, ContextCancellation>(
    contextCancellations.map(item => [item.occurrence_id, item]),
  )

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

  const cancellations: FreedSlotNotice[] = []
  type StaffWithDay = CoverageStaff & { locationIds: string[]; lessons: { interval: Interval; why: string }[]; duties: ReturnType<typeof dutyBlocks>; preference: BreakPreference; freedSlots: FreedSlot[] }
  const coverage: StaffWithDay[] = teachers.map(teacher => {
    const values = teacher.values || {}
    const base = parseJson<TeacherAvailability[]>(values.availability, [])
    const weeks = parseJson<TeacherWeekSchedule[]>(values.availabilityWeeks, [])
    const overrides = parseJson<TeacherDateOverride[]>(values.availabilityOverrides, [])
    const timeOff = parseJson<TeacherTimeOff[]>(values.timeOff, [])
    const windows = teacherAvailabilityForDate(teacherWeekAvailability(base, weeks, date), overrides, timeOff, date)
      .map(block => ({ from: block.from, to: block.to }))
    const contact = contactById.get(teacher.id)
    const phone = contact?.phone || values.phone || null
    const email = contact?.email || values.email || null
    const name = values.name || 'Unnamed staff'

    const teacherOccurrences = (occurrences || []) as { id?: string; teacher_person_id: string; wall_start: string; duration_minutes: number; status: string; source_evidence?: Record<string, unknown> | null }[]
    const lessons = teacherOccurrences
      .filter(item => item.teacher_person_id === teacher.id && item.status !== 'cancelled')
      .map(item => {
        const start = minutes(item.wall_start.slice(11, 16))
        return { interval: { from: start, to: start + Number(item.duration_minutes) }, why: 'lesson' }
      })

    const freedSlots: FreedSlot[] = teacherOccurrences
      .filter(item => item.teacher_person_id === teacher.id && item.status === 'cancelled')
      .map((item, idx) => {
        const start = minutes(item.wall_start.slice(11, 16))
        const end = start + Number(item.duration_minutes)
        const occId = item.id || `${teacher.id}-cancel-${idx}`
        const meta = item.id ? cancellationMetaById.get(item.id) : undefined
        const evidenceReason = typeof item.source_evidence?.cancellation_reason === 'string'
          ? item.source_evidence.cancellation_reason
          : typeof item.source_evidence?.reason === 'string' ? item.source_evidence.reason : null
        const classified = classifyCancellation(meta?.reason ?? evidenceReason, item.wall_start, meta?.changed_at ?? null, meta?.is_late)
        cancellations.push({
          occurrenceId: occId,
          staffId: teacher.id,
          staffName: name,
          from: start,
          to: end,
          reason: classified.reason,
          late: classified.late,
          cancelledAt: meta?.changed_at ?? null,
          phone,
          email,
        })
        return { from: start, to: end, reason: classified.reason, late: classified.late, cancelledAt: meta?.changed_at ?? null }
      })
      .sort((a, b) => a.from - b.from)

    const duties = dutyBlocks(teacher.id)
    // A yielding duty keeps its block visible but does not take the time away from a lesson.
    const busy = [...lessons, ...duties.filter(block => block.priority === 'hold')]
    return {
      id: teacher.id,
      name,
      dutyIds: parseJson<string[]>(values.adminResponsibilityIds, []),
      locationIds: parseJson<string[]>(values.locationIds, []),
      windows,
      busy,
      lessons,
      duties,
      phone,
      email,
      freedSlots,
      // What this teacher said they want, from the school's rulebook.
      preference: breakPreferenceOf(values),
    }
  })

  cancellations.sort((a, b) => a.from - b.from || a.staffName.localeCompare(b.staffName))

  const enabledResponsibilities = responsibilities.filter(item => item.values?.enabled !== 'No')
  const duties = enabledResponsibilities.map(item => {
    const window = dutyWindow(item.values?.name || '', hours)
    return { id: item.id, name: item.values?.name || 'Duty', window, verdicts: window ? dutyCoverage(item.id, window, coverage) : [] }
  })

  const openDuty = enabledResponsibilities.find(item => /\bopen/i.test(item.values?.name || ''))
  const closeDuty = enabledResponsibilities.find(item => /\bclos/i.test(item.values?.name || ''))
  const openWin = openingWindow(hours)
  const closeWin = closingWindow(hours)

  const coveredFor = (dutyRecord: Record_ | undefined, targetWindow: Interval | null) => {
    if (!targetWindow) return []
    return coverage
      .filter(person => person.duties.some(block =>
        (dutyRecord && block.dutyId === dutyRecord.id) ||
        (!dutyRecord && block.interval.from <= targetWindow.from && block.interval.to >= targetWindow.to),
      ))
      .map(person => person.name)
  }

  const opening: OpeningClosingSummary = {
    dutyId: openDuty?.id ?? null,
    dutyName: openDuty?.values?.name || 'Opening',
    window: openWin,
    coveredBy: coveredFor(openDuty, openWin),
    verdicts: openWin ? windowShortlist(openWin, coverage, { dutyId: openDuty?.id ?? null }) : [],
  }

  const closing: OpeningClosingSummary = {
    dutyId: closeDuty?.id ?? null,
    dutyName: closeDuty?.values?.name || 'Closing',
    window: closeWin,
    coveredBy: coveredFor(closeDuty, closeWin),
    verdicts: closeWin ? windowShortlist(closeWin, coverage, { dutyId: closeDuty?.id ?? null }) : [],
  }

  const events: EventShortlist[] = contextEvents
    .filter(item => item.starts_at && Number(item.duration_minutes) > 0)
    .map(item => {
      const start = minutes(String(item.starts_at).slice(0, 5))
      const win: Interval = { from: start, to: start + Number(item.duration_minutes) }
      return {
        id: item.id,
        name: item.name || 'Scheduled event',
        eventTypeName: item.event_type_name || 'Event',
        locationId: item.location_id || '',
        window: win,
        minimumStaff: Number(item.minimum_staff) || 1,
        verdicts: windowShortlist(win, coverage, { locationId: item.location_id || null }),
      }
    })
    .sort((a, b) => a.window.from - b.window.from || a.name.localeCompare(b.name))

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
    return {
      id: person.id,
      name: person.name,
      locationIds: person.locationIds,
      windows: shifts,
      blocks,
      gaps: freeWindows(shifts, taken),
      phone: person.phone,
      email: person.email,
      dutyIds: person.dutyIds,
      freedSlots: person.freedSlots,
    }
  })
  return { date, hours, duties, staff: staffDay, dutiesReadable, opening, closing, cancellations, events }
}


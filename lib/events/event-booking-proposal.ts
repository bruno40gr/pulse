import type { Catalogue } from '@/components/events/event-api'
import { eventErrors, eventHasMultipleSessions } from '@/lib/academy/event-explorer'
import type { EventDraftState } from './event-drafts'

export type EventBookingProposal = {
  id: string
  name: string
  event_type_id: string
  location_id: string
  dates: string[]
  starts_at: string
  duration_minutes: number
  sessions: { id: string; name: string; capacity: number; room_ids: string[]; instructor_id: string | null }[]
}

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const dayMilliseconds = 86400000

function calendarDate(value: string): number {
  const instant = Date.parse(`${value}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(instant) || new Date(instant).toISOString().slice(0, 10) !== value) {
    throw new Error('Choose a valid event date.')
  }
  return instant
}

function unique<T>(matches: T[], label: string): T {
  if (matches.length !== 1) throw new Error(`Choose a unique ${label} from this school; the saved selection is missing or ambiguous.`)
  return matches[0]
}

/** Pure preflight only. The database must recheck references and reserve every session atomically. */
export function eventBookingProposal(state: EventDraftState, catalogue: Catalogue): EventBookingProposal {
  const problems = eventErrors(state)
  if (problems.length) throw new Error(problems[0])
  if (state.published !== false) throw new Error('Public publishing is not enabled.')
  const type = unique(catalogue.event_types.filter(type => type.id === state.typeId), 'event type')
  const location = unique(catalogue.locations.filter(location => location.name === state.location), 'location')
  const start = calendarDate(state.start)
  const end = calendarDate(state.end)
  if (end < start || end - start > 364 * dayMilliseconds) throw new Error('Choose a date range of at most a year.')
  const schedule = state.dailySchedule
  if (!schedule || !schedule.days.length || schedule.days.some(day => !weekdays.includes(day)) || new Set(schedule.days).size !== schedule.days.length) {
    throw new Error('Choose valid schedule weekdays.')
  }
  if (state.scheduleMode === 'single' && (start !== end || schedule.days.length !== 1 || schedule.days[0] !== weekdays[new Date(start).getUTCDay()])) {
    throw new Error('Choose the weekday matching the single event date.')
  }
  const dates: string[] = []
  for (let instant = start; instant <= end; instant += dayMilliseconds) {
    const date = new Date(instant)
    if (schedule.days.includes(weekdays[date.getUTCDay()])) dates.push(date.toISOString().slice(0, 10))
  }
  if (!dates.length) throw new Error('Choose at least one offered date within the event range.')
  if (![schedule.from, schedule.to].every(time => /^(?:[01]\d|2[0-3]):(?:00|30)$/.test(time))) {
    throw new Error('Choose Calendar times in 30-minute steps.')
  }
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  const from = minutes(schedule.from)
  const to = minutes(schedule.to)
  const duration = to - from
  if (from < 360 || to > 1320 || duration < 30 || duration > 960) throw new Error('Choose Calendar times between 06:00 and 22:00.')
  if (!state.activities.length || new Set(state.activities.map(activity => activity.id)).size !== state.activities.length ||
    (!eventHasMultipleSessions(state) && state.activities.length !== 1)) throw new Error('Choose distinct event sessions.')
  const sessions = state.activities.map(activity => {
    if (!activity.id.trim() || !activity.name.trim() || activity.name.length > 200 || !Number.isInteger(activity.capacity) || activity.capacity < 1 || activity.capacity > 5000) {
      throw new Error('Each session needs a name and capacity between 1 and 5000.')
    }
    // The current editor uses the event-wide schedule. Legacy free-text overrides
    // cannot safely be interpreted as room/staff reservations.
    if (activity.schedule.trim()) throw new Error('The session schedule must use the event schedule.')
    const rooms = activity.multipleRooms ? activity.rooms?.length ? activity.rooms : [activity.room] : [activity.room]
    const roomIds = rooms.filter(name => name !== '').map(name => unique(location.rooms.filter(room => room.name === name && name.trim()), 'room').id)
    if (new Set(roomIds).size !== roomIds.length) throw new Error('Each session must use different rooms.')
    const instructor = activity.teacher ? unique((catalogue.staff ?? []).filter(person => person.values.name === activity.teacher), 'teacher or staff member').id : null
    return { id: activity.id, name: activity.name.trim(), capacity: activity.capacity, room_ids: roomIds, instructor_id: instructor }
  })
  return { id: state.id, name: state.name.trim(), event_type_id: type.id, location_id: location.id,
    dates, starts_at: schedule.from, duration_minutes: duration, sessions }
}
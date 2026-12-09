/* eslint-disable @typescript-eslint/no-require-imports -- Pure local adapter tests. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const harness = createHarness()
const { createEventDraft, eventDraftState } = harness.load('lib/events/event-drafts.ts')
const { eventBookingProposal } = harness.load('lib/events/event-booking-proposal.ts')
const catalogue = {
  event_types: [{ id: 'camp', name: 'Camp', description: '', minimum_staff: 2 }],
  locations: [{ id: 'school', name: 'School', rooms: [{ id: 'studio', name: 'Studio' }, { id: 'hall', name: 'Hall' }] }],
  staff: [{ id: 'teacher', values: { name: 'Teacher' } }],
}
function fixture() {
  const state = eventDraftState(createEventDraft(catalogue))
  return { ...state, name: 'Winter Camp', typeId: 'camp', start: '2027-01-02', end: '2027-01-11',
    scheduleMode: 'multiple', dailySchedule: { days: ['Monday', 'Saturday'], from: '10:00', to: '11:00' },
    activities: [{ id: 'music', name: 'Music', ages: '', capacity: 12, teacher: '', room: 'Studio', schedule: '' }] }
}

test('booking proposal includes only selected dates, inclusive of range boundaries', () => {
  const result = eventBookingProposal(fixture(), catalogue)
  assert.equal(Array.from(result.dates).join(), '2027-01-02,2027-01-04,2027-01-09,2027-01-11')
  assert.equal(result.location_id, 'school')
  assert.equal(result.event_type_id, 'camp')
  assert.equal(result.starts_at, '10:00')
  assert.equal(result.duration_minutes, 60)
  assert.equal(result.sessions[0].instructor_id, null)
  assert.equal(result.sessions[0].room_ids.join(), 'studio')
  assert.equal(result.sessions[0].capacity, 12)
})

test('booking proposal resolves multiple sessions and rooms without altering editor state', () => {
  const state = fixture()
  state.multipleSessions = true
  state.activities[0] = { ...state.activities[0], teacher: 'Teacher', multipleRooms: true, rooms: ['Studio', 'Hall'] }
  state.activities.push({ ...state.activities[0], id: 'art', name: 'Art', room: 'Hall', multipleRooms: false })
  const before = JSON.stringify(state)
  const result = eventBookingProposal(state, catalogue)
  assert.equal(result.sessions.length, 2)
  assert.equal(result.sessions[0].room_ids.join(), 'studio,hall')
  assert.equal(result.sessions[0].instructor_id, 'teacher')
  assert.equal(result.sessions[1].room_ids.join(), 'hall')
  assert.equal(JSON.stringify(state), before)
  assert.equal('published' in result, false)
  assert.equal('payment' in result, false)
})

test('booking proposal rejects nonexistent dates, invalid weekdays and ranges with no offered date', () => {
  for (const change of [
    { start: '2027-02-29' }, { end: '2027-02-30' }, { end: '2026-12-31' }, { end: '2028-01-02' },
    { dailySchedule: { days: ['Someday'], from: '10:00', to: '11:00' } },
    { dailySchedule: { days: ['Monday', 'Monday'], from: '10:00', to: '11:00' } },
    { start: '2027-01-03', end: '2027-01-03' },
  ]) assert.throws(() => eventBookingProposal({ ...fixture(), ...change }, catalogue))
})

test('single-date bookings require the offered weekday to match that date', () => {
  const state = { ...fixture(), scheduleMode: 'single', end: '2027-01-02' }
  assert.throws(() => eventBookingProposal(state, catalogue), /weekday/i)
  state.dailySchedule.days = ['Saturday']
  assert.equal(eventBookingProposal(state, catalogue).dates.join(), '2027-01-02')
})

test('booking proposal enforces the existing Calendar time limits without rounding values', () => {
  for (const [from, to] of [['05:30', '06:30'], ['10:15', '11:15'], ['10:00', '10:45'], ['21:30', '22:30'], ['10:00', '09:00'], ['24:00', '25:00']]) {
    assert.throws(() => eventBookingProposal({ ...fixture(), dailySchedule: { days: ['Monday'], from, to } }, catalogue), /time|schedule|Calendar/i)
  }
  const state = fixture()
  state.dailySchedule = { days: ['Monday'], from: '06:00', to: '22:00' }
  assert.equal(eventBookingProposal(state, catalogue).duration_minutes, 960)
})

test('booking proposal rejects missing or ambiguous school references', () => {
  for (const change of [{ typeId: 'removed' }, { location: 'removed' }]) {
    assert.throws(() => eventBookingProposal({ ...fixture(), ...change }, catalogue))
  }
  for (const change of [{ room: 'removed' }, { teacher: 'removed' }, { capacity: 5001 }, { multipleRooms: true, rooms: ['Studio', 'Studio'] }]) {
    const state = fixture()
    Object.assign(state.activities[0], change)
    assert.throws(() => eventBookingProposal(state, catalogue))
  }
  assert.throws(() => eventBookingProposal(fixture(), { ...catalogue, locations: [...catalogue.locations, catalogue.locations[0]] }), /ambiguous|unique/i)
  assert.throws(() => eventBookingProposal(fixture(), { ...catalogue, locations: [{ ...catalogue.locations[0], rooms: [...catalogue.locations[0].rooms, catalogue.locations[0].rooms[0]] }] }), /ambiguous|unique/i)
  const state = fixture()
  state.activities[0].teacher = 'Teacher'
  assert.throws(() => eventBookingProposal(state, { ...catalogue, staff: [...catalogue.staff, catalogue.staff[0]] }), /ambiguous|unique/i)
})

test('rooms can be assigned later without inventing a reservation', () => {
  const state = fixture()
  state.activities[0].room = ''
  assert.equal(eventBookingProposal(state, catalogue).sessions[0].room_ids.length, 0)
  state.activities[0].multipleRooms = true
  state.activities[0].rooms = ['Studio', '']
  assert.equal(eventBookingProposal(state, catalogue).sessions[0].room_ids.join(), 'studio')
})

test('booking proposal rejects duplicate session identities and legacy per-session schedules', () => {
  const state = fixture()
  state.multipleSessions = true
  state.activities.push({ ...state.activities[0] })
  assert.throws(() => eventBookingProposal(state, catalogue), /session/i)
  state.activities.pop()
  state.activities[0].schedule = 'Monday, 1–4 pm'
  assert.throws(() => eventBookingProposal(state, catalogue), /schedule/i)
})

test('offered dates remain stable across leap days and daylight-saving boundaries', () => {
  const state = fixture()
  state.start = '2028-02-28'
  state.end = '2028-03-01'
  state.dailySchedule.days = ['Monday', 'Tuesday', 'Wednesday']
  assert.equal(eventBookingProposal(state, catalogue).dates.join(), '2028-02-28,2028-02-29,2028-03-01')
  state.start = '2027-03-13'
  state.end = '2027-03-15'
  state.dailySchedule.days = ['Saturday', 'Sunday', 'Monday']
  assert.equal(eventBookingProposal(state, catalogue).dates.join(), '2027-03-13,2027-03-14,2027-03-15')
})

test('booking proposal preserves free and paid configuration without executing financial actions', () => {
  const state = fixture()
  const expected = JSON.stringify(eventBookingProposal(state, catalogue))
  state.payment = 'Deposit'
  state.approval = true
  state.price = '400'
  state.deposit = '40'
  assert.equal(JSON.stringify(eventBookingProposal(state, catalogue)), expected)
  state.payment = 'Free'
  assert.equal(JSON.stringify(eventBookingProposal(state, catalogue)), expected)
  state.published = true
  assert.throws(() => eventBookingProposal(state, catalogue), /publishing/i)
})
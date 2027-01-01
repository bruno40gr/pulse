/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { availabilityAnswer } = createHarness().load('lib/agent/availability.ts')
const day = '2027-01-15'
const now = new Date('2027-01-12T17:00:00Z')
const teacher = { id: 'alex', name: 'Alex Smith', instruments: ['Piano'], values: {
  name: 'Alex Smith', availability: JSON.stringify([{ day: 4, from: 840, to: 1080 }]),
  assignments: JSON.stringify([{ serviceId: 'piano' }]), location: 'main',
} }
const service = { id: 'piano', values: { name: 'Piano', formats: '["private"]', durations: '30,45,60' } }
const school = {
  timezone: 'America/Los_Angeles', starts_on: '2027-01-01', through_date: '2027-02-28',
  services: [service], teachers: [teacher], rooms: [{ room_id: 'a', location_id: 'main', name: 'Main / A', service_ids: ['piano'], capacity: 2 }],
  occurrences: [{ teacher_id: 'alex', person_id: 'another', wall_start: day + 'T16:00:00', duration: 30 }], blocks: [],
}
const workspace = { snapshot: { data: { lessons: [], students: [], calendarBookings: [] } }, setup: {
  teachers: [teacher], services: [service], locations: [{ id: 'main', rooms: [{ id: 'a', name: 'A', capacity: '2', allServices: true }] }], policies: [],
} }
const question = 'Find me Alex next availability for piano on Friday at 4pm'
const ask = (q = question, prior, calendar = [], patch = {}) => availabilityAnswer({ ...school, ...patch }, calendar, workspace, q, prior, now)
test('one-off openings use school dates, teacher occupancy, room fit and duration', () => {
  const first = ask()
  assert.match(first.answer, /4:00 PM is unavailable.*4:30 PM.*5:00 PM.*5:30 PM/)
  assert.equal(first.schedule.day, day)
  assert.equal(first.openings.notice, '4:00 PM is unavailable.')
  assert.equal(first.openings.slots[0].room, 'Main / A')
  assert.equal(first.openings.slots[0].start, '4:30 PM')
  assert.equal(first.openings.slots[0].end, '5:00 PM')
  assert.equal(first.answer.split('Main / A').length, 2)
  assert.doesNotMatch(first.answer, /another/)
  const longer = ask('60 minutes', first.schedule)
  assert.equal(longer.openings.slots.length, 2)
  assert.equal(longer.openings.slots[1].end, '6:00 PM')
  assert.match(longer.answer, /60-minute lesson.*4:30 PM.*5:00 PM/)
  assert.doesNotMatch(longer.answer, /5:30 PM/)
  assert.match(ask('4:45pm', first.schedule).answer, /half hour.*5:00 PM/)
  assert.match(ask('5pm', first.schedule).answer, /5:00 PM/)
})
test('duties, multi-teacher events, room conflicts and PTO remove options', () => {
  const event = { kind: 'event', date: day, start: '16:30', end: '17:00', studentIds: [] }
  for (const extra of [{ teacherIds: ['other','alex'] }, { teacherId: 'alex', kind: 'admin' }, { roomId: 'a' }]) {
    assert.doesNotMatch(ask(question, null, [{ ...event, ...extra }]).answer, /4:30 PM/)
  }
  const absent = { ...teacher, values: { ...teacher.values, timeOff: JSON.stringify([{ start: day, end: day, allDay: true }]) } }
  assert.match(ask(question, null, [], { teachers: [absent] }).answer, /no matching/)
  assert.match(ask(question, null, [], { rooms: [] }).answer, /suitable room/)
})
test('ambiguous teachers, recurring moves and unreviewed dates produce no openings', () => {
  assert.equal(ask(question, null, [], { teachers: [teacher, { ...teacher, name: 'Alex Brown' }] }).status, 'clarify')
  assert.equal(ask(question + ' every week').status, 'clarify')
  assert.equal(ask(question, null, [], { through_date: '2027-01-14' }).status, 'clarify')
})

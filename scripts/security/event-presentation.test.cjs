/* eslint-disable @typescript-eslint/no-require-imports -- Offline presentation checks. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { eventAgeRange, eventCapacity, eventDateRange, eventTimeRange, eventWhere } = createHarness().load('lib/events/event-presentation.ts')

test('event dates use readable ordinal dates, preserve years and never shift time zones', () => {
  assert.equal(eventDateRange('2027-01-02', '2027-01-04'), 'January 2nd through January 4th, 2027')
  for (const [day, suffix] of [[1, 'st'], [3, 'rd'], [11, 'th'], [12, 'th'], [13, 'th'], [21, 'st'], [22, 'nd'], [23, 'rd']]) {
    assert.equal(eventDateRange(`2027-01-${String(day).padStart(2, '0')}`), `January ${day}${suffix}, 2027`)
  }
  assert.equal(eventDateRange('2026-12-31', '2027-01-01'), 'December 31st, 2026 through January 1st, 2027')
  assert.equal(eventDateRange(''), 'Date to be assigned')
})

test('event schedules distinguish morning, noon, midnight and overnight end times', () => {
  assert.equal(eventTimeRange('10:00:00', 60), '10 AM until 11 AM')
  assert.equal(eventTimeRange('11:30', 60), '11:30 AM until 12:30 PM')
  assert.equal(eventTimeRange('23:30', 60), '11:30 PM until 12:30 AM')
})

test('poster location includes the real school and distinct selected rooms', () => {
  assert.equal(eventWhere('Hey Learner Music Academy', 'Hey Learner Music Academy', ['Room 5', 'Room 5']), 'Hey Learner Music Academy · Room 5')
  assert.equal(eventWhere('', '', []), 'To be assigned')
})

test('poster preserves session capacity and age restrictions without adding capacities or merging ages', () => {
  const sessions = [{ name: 'Rhythm', capacity: 8, ages: '6–9' }, { name: 'Melody', capacity: 12, ages: '10+' }]
  assert.equal(eventCapacity(sessions, 8), 'Rhythm: 8 participants · Melody: 12 participants')
  assert.equal(eventAgeRange(sessions), 'Rhythm: 6–9 · Melody: 10+')
  assert.equal(eventCapacity([{ name: '', capacity: 1 }], 8), '1 participant')
  assert.equal(eventCapacity([], 8), '8 participants')
  assert.equal(eventCapacity(sessions.map(session => ({ ...session, capacity: 8 })), 8), '8 participants')
  assert.equal(eventAgeRange(sessions.map(session => ({ ...session, ages: '6–9' }))), '6–9')
  assert.equal(eventAgeRange([]), 'All ages')
  assert.equal(eventAgeRange([{ name: '', ages: '' }, { name: '', ages: '12+' }]), 'Session 1: All ages · Session 2: 12+')
})
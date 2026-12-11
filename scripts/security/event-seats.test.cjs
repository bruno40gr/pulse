/* eslint-disable @typescript-eslint/no-require-imports -- Offline domain regression tests. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { sessionSeats, orderedWaitlist, sessionParticipants } = createHarness().load('lib/events/event-seats.ts')
const person = (id, status, sessionId = 'music') => ({ id, name: id, status, sessionId })

test('three confirmed, five vacant seats, prospects and no waitlist coexist', () => {
  const people = [person('a', 'confirmed'), person('b', 'confirmed'), person('c', 'confirmed'), person('d', 'interested')]
  const seats = sessionSeats({ id: 'music', capacity: 8 }, people)
  assert.equal(seats.length, 8)
  assert.equal(seats.filter(seat => seat.person).length, 3)
  assert.equal(seats.filter(seat => !seat.person).length, 5)
  assert.equal(orderedWaitlist(people).length, 0)
})

test('a full session may have prospects without anyone requesting a waitlist place', () => {
  const people = [person('a', 'confirmed'), person('b', 'interested')]
  assert.equal(sessionSeats({ id: 'music', capacity: 1 }, people).filter(seat => !seat.person).length, 0)
  assert.equal(orderedWaitlist(people).length, 0)
})

test('whole-event participants occupy each session; another session does not', () => {
  const people = [person('a', 'confirmed', null), person('b', 'confirmed', 'art'), person('c', 'awaiting_payment')]
  assert.equal(sessionSeats({ id: 'music', capacity: 2 }, people).filter(seat => seat.person).length, 1)
  assert.equal(sessionParticipants(people, 'art').length, 2)
})

test('waitlist is ordered by request time, with a stable identity tie-breaker', () => {
  const people = [{ ...person('b', 'waitlisted'), waitlistedAt: '2026-12-10T10:00:00Z' },
    { ...person('a', 'waitlisted'), waitlistedAt: '2026-12-10T10:00:00Z' },
    { ...person('c', 'waitlisted'), waitlistedAt: '2026-12-10T09:00:00Z' }, person('d', 'interested')]
  assert.equal(orderedWaitlist(people).map(person => person.id).join(','), 'c,a,b')
})

test('Beta enrollment accepts overflow and automatic removal promotes the oldest request', () => {
  const { newExplorerEvent, registerExplorerPerson, removeExplorerRegistration } = createHarness().load('lib/academy/event-explorer.ts')
  const event = { ...newExplorerEvent('event'), payment: 'Free', approval: false,
    activities: [{ id: 'music', capacity: 1 }] }
  let rows = registerExplorerPerson(event, [], 'first', 'music')
  rows = registerExplorerPerson(event, rows, 'second', 'music')
  assert.equal(rows[0].status, 'Confirmed')
  assert.equal(rows[1].status, 'Waitlisted')
  assert.ok(rows[1].waitlistedAt)
  assert.equal(removeExplorerRegistration(event, rows, rows[0].id, false)[0].status, 'Waitlisted')
  assert.equal(removeExplorerRegistration(event, rows, rows[0].id, true)[0].status, 'Confirmed')
})
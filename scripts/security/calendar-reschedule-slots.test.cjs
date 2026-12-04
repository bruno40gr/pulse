/* eslint-disable @typescript-eslint/no-require-imports -- Local reproduction of the reschedule rules. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

const harness = createHarness()
const booking = harness.load('beta-source/lib/academy-calendar-booking.ts')
const schedule = harness.load('beta-source/lib/beta-academy-schedule.ts')

const availability = JSON.stringify([0, 1, 2, 3, 4].map((day, index) => ({ id: `a${index}`, day, from: 840, to: 1200 })))
const setup = {
  school: [{ id: 'school', values: { name: 'Headliner', timezone: 'America/Los_Angeles' } }],
  services: [{ id: 'svc-guitar', values: { name: 'Guitar', durations: '30, 60' } }],
  teachers: [{ id: 'teacher-1', values: { name: 'Noah Campos', availability, assignments: JSON.stringify([{ serviceId: 'svc-guitar', maxLevel: 1 }]), serviceIds: JSON.stringify(['svc-guitar']), location: 'loc-1' } }],
  locations: [{ id: 'loc-1', values: { name: 'Main' }, rooms: [{ id: 'room-1', name: 'Taylor Swift', locationId: 'loc-1' }] }],
  policies: [],
}
const empty = { students: [], accounts: [], lessons: [], calendarBookings: [], makeups: [] }
const withStudent = { ...empty, students: [{ id: 'student-1', firstName: 'Kai', lastName: 'Morris', enrollments: [] }] }
const proposal = {
  id: 'occurrence-1', kind: 'lesson', title: 'Guitar', date: '2026-12-14', time: '18:00', duration: 30,
  teacherId: 'teacher-1', roomId: '', serviceId: 'svc-guitar', studentIds: ['student-1'],
  groupId: '', repeat: 'once', until: '2026-12-14', publicOnly: false, status: 'Scheduled',
}
const context = data => ({ data, setup, groups: [], occurrences: [] })

test('a lesson whose student lives in the database would have been refused, and is not', () => {
  // This is the bug that made every slot vanish on the real calendar: the rule reads
  // participants from the workspace document, which holds no students.
  assert.equal(booking.bookingReason(context(empty), proposal, false), 'A participant is no longer in the academy.')
  assert.equal(booking.bookingReason(context(withStudent), proposal, false), null)
})

test('the teacher a slot offers is one the rules can resolve', () => {
  const teachers = schedule.betaAcademyTeachers(setup)
  const available = schedule.betaAvailableTeachers(teachers, { instrument: 'Guitar', duration: 30 }, '2026-12-14', '18:00', [], 'student-1')
  assert.equal(available.length, 1)
  assert.ok(setup.teachers.some(item => item.id === available[0].id))
  assert.equal(booking.bookingReason(context(withStudent), { ...proposal, teacherId: available[0].id }, false), null)
})

test('a teacher outside their hours is still refused', () => {
  assert.equal(booking.bookingReason(context(withStudent), { ...proposal, time: '08:00' }, false), 'The teacher is unavailable during this time.')
})

/* eslint-disable @typescript-eslint/no-require-imports -- Local reproduction of the reschedule rules. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

const harness = createHarness()
const booking = harness.load('lib/academy/academy-calendar-booking.ts')
const schedule = harness.load('lib/academy/beta-academy-schedule.ts')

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

const { schoolLessonStatus, currentMoveSource } = harness.load('lib/academy/beta-academy-calendar.ts')
test('a free teacher and room allow siblings in parallel, but not the same student in another session', () => {
  const reason = (studentIds, status) => booking.bookingReason({ ...context(withStudent), occurrences: [{
    id: 'other', kind: 'lesson', date: proposal.date, start: '17:45', end: '18:15',
    teacherName: 'Other teacher', room: 'Other room', studentIds, status: schoolLessonStatus(status),
  }] }, proposal, false)
  assert.equal(reason(['sibling'], 'confirmed'), null)
  assert.equal(reason(['sibling', 'student-1'], 'confirmed'), 'A participant already has a booking at this time.')
  assert.equal(reason(['student-1'], 'cancelled'), null)
})

test('refresh cannot silently move a removed, changed or cancelled lesson', () => {
  const source = { ...proposal, start: proposal.time, end: '18:30', seriesId: 'series', seriesRevision: 2 }
  assert.equal(currentMoveSource(source, [{ ...source }]), true)
  assert.equal(currentMoveSource(source, []), false)
  for (const patch of [{ seriesRevision: 3 }, { studentIds: ['sibling'] }, { status: 'Cancelled' },
    { privateMakeup: true }, { start: '18:15' }, { teacherId: 'teacher-2' }]) {
    assert.equal(currentMoveSource(source, [{ ...source, ...patch }]), false)
  }
})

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

test('a semi-private service with no capacity set can still be roomed', () => {
  // Production Piano declares semi-private and leaves capacity empty. Reading "unset" as
  // infinite made the required size Infinity, so no room ever qualified and every Piano
  // move was refused with "The required participant capacity exceeds room capacity."
  const semi = {
    ...setup,
    services: [{ id: 'svc-piano', values: { name: 'Piano', durations: '30, 60', formats: JSON.stringify(['private', 'semi']), capacity: '' } }],
    teachers: [{ id: 'teacher-1', values: { name: 'Noah Campos', availability, assignments: JSON.stringify([{ serviceId: 'svc-piano', maxLevel: 1 }]), location: 'loc-1' } }],
    locations: [{ id: 'loc-1', values: { name: 'Main' }, rooms: [{ id: 'room-1', name: 'Franz Liszt', locationId: 'loc-1', capacity: '3', allServices: true, serviceIds: JSON.stringify([]) }] }],
  }
  const piano = { ...proposal, title: 'Piano', serviceId: 'svc-piano', roomId: 'room-1' }
  assert.equal(booking.bookingReason({ data: withStudent, setup: semi, groups: [], occurrences: [] }, piano, false), null)
  // A room that genuinely cannot hold the planned size is still refused.
  const tiny = { ...semi, locations: [{ id: 'loc-1', values: { name: 'Main' }, rooms: [{ id: 'room-1', name: 'Franz Liszt', locationId: 'loc-1', capacity: '0', allServices: true, serviceIds: JSON.stringify([]) }] }] }
  assert.equal(booking.bookingReason({ data: withStudent, setup: tiny, groups: [], occurrences: [] }, piano, false), 'The required participant capacity exceeds room capacity.')
})

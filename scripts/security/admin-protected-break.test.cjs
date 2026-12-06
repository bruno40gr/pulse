/* eslint-disable @typescript-eslint/no-require-imports -- Offline protected-rest and persisted server validation contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const { teachingPolicyReason: reason, readSchedulingPolicy } = h.load('beta-source/lib/academy-scheduling-policy.ts')
const { academySchedulingError: validate } = h.load('lib/academy-scheduling-validation.ts')
const { bookingReason, saveCalendarBooking, replaceCalendarAssignment } = h.load('beta-source/lib/academy-calendar-booking.ts')
const { betaCalendarOccurrences } = h.load('beta-source/lib/beta-academy-calendar.ts')
const clock = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
const teaching = Array.from({ length: 8 }, (_, i) => ({ time: clock(540 + i * 30), duration: 30 }))
const date = '2026-11-23'
const rest = { time: '13:00', duration: 30, includeTenMinuteBreak: true }
function fixture() {
  return {
    setup: { teachers: [{ id: 'staff', values: { name: 'Instructor', canPerformAdmin: 'yes', locationIds: '["school"]', assignments: '[{"serviceId":"piano","maxLevel":2}]', availability: JSON.stringify(Array.from({ length: 7 }, (_, day) => ({ id: `hours-${day}`, day, from: 540, to: 1260 }))) } }],
      locations: [{ id: 'school', values: { name: 'School' }, rooms: [{ id: 'room', name: 'Room', capacity: '2', serviceIds: ['piano'] }] }],
      services: [{ id: 'piano', values: { name: 'Piano', durations: '30', formats: '["private"]' } }], policies: [], adminResponsibilities: [{ id: 'closing', values: { name: 'Closing', enabled: 'Yes' } }] },
    snapshot: { data: { students: [], lessons: [], accounts: [], calendarBookings: [] }, makeups: { items: [], absences: [] } },
  }
}
function admin(overrides = {}) { return { id: 'admin', kind: 'admin', title: 'Administrative time · Closing', date, time: '13:00', duration: 30, teacherId: 'staff', teacherName: 'Instructor', roomId: '', locationId: 'school', responsibilityId: 'closing', responsibilityName: 'Closing', studentIds: [], groupId: '', serviceId: '', repeat: 'once', until: date, publicOnly: false, status: 'Scheduled', includeTenMinuteBreak: true, ...overrides } }
function context(state) { return { setup: state.setup, data: state.snapshot.data, groups: [], occurrences: betaCalendarOccurrences(state.snapshot.data, [], [], [date]) } }
function fullTeachingDay() {
  const state = fixture()
  const sessions = [...teaching, { time: '13:30', duration: 30 }]
  state.snapshot.data.students = sessions.map((s, i) => ({ id: `student-${i}`, firstName: 'Test', lastName: String(i), enrollments: [{ id: `enrollment-${i}`, studentId: `student-${i}`, teacherId: 'staff', teacher: 'Instructor', serviceId: 'piano', service: 'Private', program: 'Piano', start: date, frequency: 'One-off', status: 'active', level: 1, ...s }] }))
  state.snapshot.data.lessons = sessions.map((s, i) => ({ id: `lesson-${i}`, enrollmentId: `enrollment-${i}`, date, time: s.time, room: 'Room', status: 'Scheduled' }))
  state.snapshot.data.calendarBookings.push(admin())
  return state
}
test('protected prefix resets teaching while remaining Admin is work; legacy default unchanged', () => {
  const policy = readSchedulingPolicy()
  assert.equal(policy.restMinutes, 30, 'Normal half-hour controls are unchanged')
  assert.equal(reason(teaching, '13:30', 30, policy, [rest]), null)
  assert.match(reason(teaching, '13:30', 30, policy, [{ ...rest, includeTenMinuteBreak: false }]), /slot must stay free/)
  assert.match(reason(teaching, '13:30', 30, policy, [{ time: '13:00', duration: 30 }]), /slot must stay free/)
})
test('another work commitment cannot double-count the protected rest', () => {
  assert.match(reason(teaching, '13:30', 30, readSchedulingPolicy(), [rest, { time: '13:00', duration: 5 }]), /slot must stay free/)
  assert.match(reason(teaching, '13:30', 30, readSchedulingPolicy(), [{ ...rest, time: '12:30', duration: 60 }]), /slot must stay free/)
  assert.equal(reason(teaching, '14:00', 30, readSchedulingPolicy(), [{ ...rest, duration: 60 }]), null)
})
test('server accepts protected break and rejects toggling it off across a full teaching run', () => {
  const state = fullTeachingDay()
  assert.equal(validate(state, null, date), null)
  const previous = JSON.parse(JSON.stringify(state))
  state.snapshot.data.calendarBookings[0].includeTenMinuteBreak = false
  assert.match(validate(state, previous, date), /slot must stay free/)
  delete state.snapshot.data.calendarBookings[0].includeTenMinuteBreak
  assert.match(validate(state, previous, date), /slot must stay free/)
})
test('both save orders use protected rest when checking an Admin assignment or a teaching proposal', () => {
  const state = fullTeachingDay(), c = context(state)
  assert.equal(bookingReason(c, admin()), null)
  assert.equal(bookingReason(c, { ...admin({ id: 'lesson-8', kind: 'lesson', time: '13:30', includeTenMinuteBreak: undefined }), serviceId: 'piano', level: 1, roomId: 'room', studentIds: ['student-8'] }), null)
})
test('entire visual block stays reserved, including its protected prefix', () => {
  const state = fixture(); state.snapshot.data.calendarBookings.push(admin())
  const probe = { ...admin({ id: 'other', includeTenMinuteBreak: undefined }), kind: 'block' }
  assert.match(bookingReason(context(state), probe), /already assigned|booking/)
  assert.match(bookingReason(context(state), admin({ id: 'other' })), /already assigned|booking/)
  assert.equal(betaCalendarOccurrences(state.snapshot.data, [], [], [date]).length, 1)
  assert.equal(context(state).occurrences[0].includeTenMinuteBreak, true)
})
test('malformed break flags and non-Admin break requests are rejected even on cancelled rows', () => {
  for (const value of ['true', 10, null, {}, []]) {
    const state = fixture(); state.snapshot.data.calendarBookings.push(admin({ includeTenMinuteBreak: value, status: 'Cancelled' }))
    assert.match(validate(state, null, date), /only available inside an Admin/)
  }
  for (const kind of ['block', 'lesson', 'front-desk']) {
    const state = fixture(); state.snapshot.data.calendarBookings.push(admin({ kind }))
    assert.match(validate(state, null, date), /only available inside an Admin/)
  }
})
test('recurring save/reopen retains one identity, protected prefix and duty label', () => {
  const state = fixture(); const saved = saveCalendarBooking(context(state), admin({ repeat: 'weekly', until: '2026-12-07' }))
  state.snapshot.data = JSON.parse(JSON.stringify(saved))
  assert.equal(state.snapshot.data.calendarBookings.length, 1)
  assert.equal(state.snapshot.data.calendarBookings[0].includeTenMinuteBreak, true)
  assert.equal(state.snapshot.data.calendarBookings[0].responsibilityName, 'Closing')
  const occurrences = betaCalendarOccurrences(state.snapshot.data, [], [], [date, '2026-11-30', '2026-12-07'])
  assert.equal(occurrences.length, 3)
  assert.ok(occurrences.every(o => o.includeTenMinuteBreak && o.start === '13:00' && o.end === '13:30'))
  assert.equal(validate(state, null, date), null)
})
test('protected split still respects recurring time off and legacy rows without the option', () => {
  const state = fixture(); state.snapshot.data.calendarBookings.push(admin({ repeat: 'weekly', until: '2026-12-07' }))
  state.setup.teachers[0].values.timeOff = '[{"id":"off","start":"2026-11-30","end":"2026-11-30","allDay":true}]'
  assert.match(validate(state, null, date), /2026-11-30.*unavailable/)
  state.setup.teachers[0].values.timeOff = '[]'
  delete state.snapshot.data.calendarBookings[0].includeTenMinuteBreak
  assert.equal(validate(state, null, date), null)
})
test('single occurrence replacement preserves earlier split and can change future break choices', () => {
  const state = fixture(); state.snapshot.data.calendarBookings.push(admin({ repeat: 'weekly', until: '2026-12-07' }))
  const next = replaceCalendarAssignment(context(state), 'admin', admin({ id: 'replacement', includeTenMinuteBreak: false }), 'occurrence', '2026-11-30')
  const occurrences = betaCalendarOccurrences(next, [], [], [date, '2026-11-30', '2026-12-07'])
  assert.equal(occurrences.length, 3)
  assert.equal(occurrences.find(o => o.date === date).includeTenMinuteBreak, true)
  assert.equal(occurrences.find(o => o.date === '2026-11-30').includeTenMinuteBreak, false)
  assert.equal(occurrences.find(o => o.date === '2026-12-07').includeTenMinuteBreak, true)
  assert.equal(validate({ ...state, snapshot: { ...state.snapshot, data: next } }, state, date), null)
})
test('future-tail replacement preserves prior protected work and changes only the new tail', () => {
  const state = fixture(); state.snapshot.data.calendarBookings.push(admin({ repeat: 'weekly', until: '2026-12-07' }))
  const next = replaceCalendarAssignment(context(state), 'admin', admin({ id: 'tail', includeTenMinuteBreak: false }), 'future', '2026-11-30')
  const occurrences = betaCalendarOccurrences(next, [], [], [date, '2026-11-30', '2026-12-07'])
  assert.equal(occurrences.length, 3)
  assert.equal(occurrences.find(o => o.date === date).includeTenMinuteBreak, true)
  assert.ok(occurrences.filter(o => o.date !== date).every(o => o.bookingId === 'tail' && !o.includeTenMinuteBreak))
  assert.equal(validate({ ...state, snapshot: { ...state.snapshot, data: next } }, state, date), null)
})
test('break never grants teaching qualification or bypasses staff time off', () => {
  const state = fullTeachingDay()
  state.setup.teachers[0].values.assignments = '[]'
  assert.match(validate(state, null, date), /does not teach/)
  const available = fixture(); available.snapshot.data.calendarBookings.push(admin())
  available.setup.teachers[0].values.timeOff = JSON.stringify([{ id: 'rest-is-not-work-permission', start: date, end: date, allDay: false, from: 780, to: 790 }])
  assert.match(validate(available, null, date), /unavailable/)
})
/* eslint-disable @typescript-eslint/no-require-imports -- Offline agreement check between the booking picker and the calendar. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const { bookingReason } = h.load('beta-source/lib/academy-calendar-booking.ts')
const { createDemoSetup } = h.load('beta-source/lib/odeon-demo-setup.ts')
const createDemoWorkspace = h.load('beta-source/lib/odeon-demo-workspace.ts').createDemoWorkspace

function fixture() {
  const setup = JSON.parse(JSON.stringify(createDemoSetup()))
  const data = JSON.parse(JSON.stringify(createDemoWorkspace().data))
  const room = setup.locations.flatMap(location => (location.rooms || []).map(item => ({ ...item, locationId: location.id })))
    .find(item => Number(item.capacity) >= 1 && (item.allServices || (item.serviceIds || []).length))
  const service = setup.services.find(item => item.id === (room.serviceIds || [])[0]) || setup.services[0]
  const teacher = setup.teachers.find(item => {
    const assignments = JSON.parse(item.values.assignments || '[]')
    const locations = JSON.parse(item.values.locationIds || '[]')
    return (assignments.some(entry => entry.serviceId === service.id) || item.values.service === service.id)
      && (!locations.length || locations.includes(room.locationId))
  })
  const student = data.students[0]
  return { setup, data, room, service, teacher, student }
}

test('a time the calendar shows as booked is refused by the picker once it sees the same commitments', () => {
  const { setup, data, room, service, teacher, student } = fixture()
  assert.ok(room && service && teacher && student, 'demo school must provide a teacher, room, service and student')
  const date = '2026-11-05'
  const booking = {
    id: 'probe', kind: 'lesson', title: 'Probe lesson', date, time: '16:00', duration: 30,
    serviceId: service.id, teacherId: teacher.id, roomId: room.id, studentIds: [student.id],
    groupId: '', repeat: 'once', until: date, publicOnly: false, status: 'Scheduled',
  }
  const existing = [{
    id: 'existing-lesson', date, start: '16:00', end: '16:30', kind: 'lesson', status: 'Scheduled',
    teacherId: teacher.id, teacherIds: [teacher.id], teacherName: teacher.values.name,
    room: room.name, rooms: [room.name], studentIds: [],
  }]

  // Today the picker receives an empty list, so it offers a time the calendar draws as busy.
  assert.equal(bookingReason({ data, setup, groups: [], occurrences: [] }, booking), null)
  // With the calendar's own occurrences it refuses, which is the agreement we need.
  assert.equal(bookingReason({ data, setup, groups: [], occurrences: existing }, booking), 'The teacher already has a booking.')
})

test('a free time stays offered when the same commitments are supplied', () => {
  const { setup, data, room, service, teacher, student } = fixture()
  const date = '2026-11-05'
  const booking = {
    id: 'probe', kind: 'lesson', title: 'Probe lesson', date, time: '16:00', duration: 30,
    serviceId: service.id, teacherId: teacher.id, roomId: room.id, studentIds: [student.id],
    groupId: '', repeat: 'once', until: date, publicOnly: false, status: 'Scheduled',
  }
  const elsewhere = [{
    id: 'other-room-lesson', date, start: '16:00', end: '16:30', kind: 'lesson', status: 'Scheduled',
    teacherId: 'someone-else', teacherIds: ['someone-else'], teacherName: 'Someone else',
    room: 'Another room', rooms: ['Another room'], studentIds: [],
  }]
  assert.equal(bookingReason({ data, setup, groups: [], occurrences: elsewhere }, booking), null)
})


test('editing a booking does not conflict with itself', () => {
  const { setup, data, room, service, teacher, student } = fixture()
  const date = '2026-11-05'
  const booking = {
    id: 'editing-this', kind: 'lesson', title: 'Probe lesson', date, time: '16:00', duration: 30,
    serviceId: service.id, teacherId: teacher.id, roomId: room.id, studentIds: [student.id],
    groupId: '', repeat: 'once', until: date, publicOnly: false, status: 'Scheduled',
  }
  // The list now includes the booking being edited, exactly as the calendar draws it.
  const occurrences = [{
    id: booking.id, bookingId: booking.id, date, start: '16:00', end: '16:30', kind: 'event', status: 'Scheduled',
    teacherId: teacher.id, teacherIds: [teacher.id], teacherName: teacher.values.name,
    room: room.name, rooms: [room.name], studentIds: [student.id],
  }]
  assert.equal(bookingReason({ data, setup, groups: [], occurrences }, booking), null)
})


test('a renamed teacher is still recognised by record id', () => {
  const { setup, data, room, service, teacher, student } = fixture()
  const date = '2026-11-05'
  const renamed = JSON.parse(JSON.stringify(setup))
  renamed.teachers.find(item => item.id === teacher.id).values.name = 'Renamed teacher'
  const booking = {
    id: 'probe', kind: 'lesson', title: 'Probe lesson', date, time: '16:00', duration: 30,
    serviceId: service.id, teacherId: teacher.id, roomId: room.id, studentIds: [student.id],
    groupId: '', repeat: 'once', until: date, publicOnly: false, status: 'Scheduled',
  }
  const occurrences = [{
    id: 'existing-lesson', date, start: '16:00', end: '16:30', kind: 'lesson', status: 'Scheduled',
    teacherIds: [teacher.id], teacherName: teacher.values.name, room: room.name, rooms: [room.name], studentIds: [],
  }]
  assert.equal(bookingReason({ data, setup: renamed, groups: [], occurrences }, booking), 'The teacher already has a booking.')
})

test('a room clash is recognised by record id even when the booking stored no room name', () => {
  const { setup, data, room, service, teacher, student } = fixture()
  const date = '2026-11-05'
  setup.teachers.push({ id: 'other-teacher', values: { name: 'Other teacher', availability: JSON.stringify([{ id: 'all', day: 0, from: 480, to: 1320 }, { id: 't', day: 1, from: 480, to: 1320 }, { id: 'w', day: 2, from: 480, to: 1320 }, { id: 'th', day: 3, from: 480, to: 1320 }, { id: 'f', day: 4, from: 480, to: 1320 }, { id: 's', day: 5, from: 480, to: 1320 }, { id: 'su', day: 6, from: 480, to: 1320 }]), assignments: JSON.stringify([{ serviceId: service.id, maxLevel: 3 }]), locationIds: JSON.stringify([room.locationId]) } })
  const booking = {
    id: 'probe', kind: 'lesson', title: 'Probe lesson', date, time: '16:00', duration: 30,
    serviceId: service.id, teacherId: 'other-teacher', roomId: room.id, studentIds: [student.id],
    groupId: '', repeat: 'once', until: date, publicOnly: false, status: 'Scheduled',
  }
  const occurrences = [{
    id: 'existing-lesson', date, start: '16:00', end: '16:30', kind: 'lesson', status: 'Scheduled',
    teacherIds: [teacher.id], teacherName: teacher.values.name, roomId: room.id, room: '', studentIds: [],
  }]
  assert.equal(bookingReason({ data, setup, groups: [], occurrences }, booking), 'The room already has an exclusive booking.')
})

test('eight weeks of a busy school resolves in one pass without stalling the picker', () => {
  const { setup, data, room, service, teacher, student } = fixture()
  const { betaCalendarOccurrences } = h.load('beta-source/lib/beta-academy-calendar.ts')
  const dates = Array.from({ length: 56 }, (_, index) => {
    const next = new Date('2026-11-04T12:00:00Z'); next.setUTCDate(next.getUTCDate() + index); return next.toISOString().slice(0, 10)
  })
  const busy = { ...JSON.parse(JSON.stringify(data)), calendarBookings: dates.flatMap(date => Array.from({ length: 3 }, (_, slot) => ({
    id: `busy-${date}-${slot}`, kind: 'lesson', title: 'Existing lesson', date, time: `${9 + slot * 2}:00`, duration: 60,
    serviceId: service.id, teacherId: teacher.id, roomId: room.id, studentIds: [], groupId: '',
    repeat: 'once', until: date, publicOnly: false, status: 'Scheduled',
  }))) }
  const started = process.hrtime.bigint()
  const occurrences = betaCalendarOccurrences(busy, [], [], dates)
  const booking = {
    id: 'probe', kind: 'lesson', title: 'Probe lesson', date: dates[3], time: '16:00', duration: 30,
    serviceId: service.id, teacherId: teacher.id, roomId: room.id, studentIds: [student.id],
    groupId: '', repeat: 'once', until: dates[3], publicOnly: false, status: 'Scheduled',
  }
  for (let index = 0; index < 25; index += 1) bookingReason({ data: busy, setup, groups: [], occurrences }, booking)
  const elapsed = Number(process.hrtime.bigint() - started) / 1e6
  assert.ok(occurrences.length >= 56 * 3, 'every booked day must appear in the window')
  assert.ok(elapsed < 1500, `eight-week resolution took ${elapsed.toFixed(0)}ms`)
})

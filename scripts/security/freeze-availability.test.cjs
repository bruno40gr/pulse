/* eslint-disable @typescript-eslint/no-require-imports -- Network-free picker regression. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { nativeAvailability } = createHarness().load('lib/enrollment/native-enrollment.ts')
const teacher = '00000000-0000-0000-0000-000000000004'
function fixture() {
  return { starts_on: '2026-12-01', through_date: '2026-12-31', teachers: [{ id: teacher, name: 'Teacher', instruments: ['Piano'], values: { availability: '[{"day":1,"from":540,"to":1080}]' } }], rooms: [{ location_id: 'school', room_id: 'room', capacity: 2, service_ids: ['piano'] }], blocks: [], occurrences: [], held_slots: [{ person_id: 'pupil', teacher_id: teacher, location_id: 'school', room_id: 'room', wall_start: '2026-12-08T10:00:00', duration: 30 }] }
}
const lesson = { id: 'lesson', studentId: 'other', instrument: 'Piano', serviceId: 'piano', roomId: 'room', duration: '30' }
test('held slots remove conflicting choices without becoming lessons or mutating the directory', () => {
  const school = fixture(), before = JSON.stringify(school)
  assert.equal(nativeAvailability(school, '2026-12-08', '10:00', lesson).length, 0)
  assert.equal(nativeAvailability(school, '2026-12-08', '10:15', lesson).length, 0)
  assert.equal(nativeAvailability(school, '2026-12-08', '09:30', lesson).length, 1)
  assert.equal(nativeAvailability(school, '2026-12-08', '10:30', lesson).length, 1)
  assert.equal(nativeAvailability(school, '2026-12-15', '10:00', lesson).length, 1, 'After return the hold no longer blocks')
  assert.equal(JSON.stringify(school), before)
  assert.equal(school.occurrences.length, 0)
})
test('teacher, room and pupil reservations independently prevent reuse; unrelated resources remain free', () => {
  for (const resource of [{ teacher_id: teacher }, { location_id: 'school', room_id: 'room' }, { person_id: 'other' }]) {
    const school = fixture()
    school.held_slots = [{ ...school.held_slots[0], person_id: 'unrelated', teacher_id: 'unrelated', location_id: 'elsewhere', room_id: 'unrelated', ...resource }]
    assert.equal(nativeAvailability(school, '2026-12-08', '10:00', lesson).length, 0)
  }
  const school = fixture()
  school.held_slots[0] = { ...school.held_slots[0], person_id: 'unrelated', teacher_id: 'unrelated', location_id: 'elsewhere', room_id: 'room' }
  assert.equal(nativeAvailability(school, '2026-12-08', '10:00', lesson).length, 1)
})
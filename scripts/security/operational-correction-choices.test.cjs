/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic saved-school contracts only. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const choices = createHarness().load('lib/operational-correction-choices.ts').correctionChoices
function school() {
  return { revision: 3, instructors: [{ id: 'teacher', name: 'Native teacher' }, { id: 'other', name: 'Other teacher' }],
    bindings: [{ location_id: 'school', room_id: 'one', calendar_location: 'Legacy school', calendar_room: 'Legacy room' }],
    setup: { teachers: [{ id: 'teacher', values: { serviceIds: '["piano"]' } }],
      locations: [{ id: 'school', values: { name: 'Saved school' }, rooms: [{ id: 'one', name: 'Saved room', capacity: '3', serviceIds: ['piano'] }] }],
      calendarPolicy: [{ values: { policy: JSON.stringify({ series: [{ series_id: 'series', service_id: 'piano', required_people: 3 }] }) } }] } }
}
test('choices resolve native teachers and saved bindings, not labels or arbitrary resources', () => {
  const result = choices(school(), 'series', 30)
  assert.equal(result.teachers.length, 1)
  assert.equal(result.teachers[0].name, 'Native teacher')
  assert.equal(result.rooms[0].label, 'Saved school / Saved room')
  assert.equal(result.rooms[0].calendar_room, 'Legacy room')
})
test('missing service review, native ownership, qualifications or bindings never offer alternatives', () => {
  for (const mutate of [s => { s.setup = null }, s => { s.setup.calendarPolicy = [] }]) {
    const s = school(); mutate(s)
    assert.equal(choices(s, 'series', 30).teachers.length, 0)
    assert.equal(choices(s, 'series', 30).rooms.length, 0)
  }
  for (const mutate of [s => { s.instructors = [] }, s => { s.setup.teachers[0].values.serviceIds = '["drums"]' }, s => { s.setup.teachers[0].values.serviceIds = 'broken' }]) {
    const s = school(); mutate(s); assert.equal(choices(s, 'series', 30).teachers.length, 0)
  }
  for (const mutate of [s => { s.bindings = [] }, s => { s.setup.locations[0].rooms[0].capacity = '' }, s => { s.setup.locations[0].rooms[0].capacity = '2' }, s => { s.setup.locations[0].rooms[0].serviceIds = ['drums'] }, s => { s.bindings[0].room_id = 'unbound' }]) {
    const s = school(); mutate(s); assert.equal(choices(s, 'series', 30).rooms.length, 0)
  }
  assert.equal(choices(school(), 'different-series', 30).teachers.length, 0)
  assert.equal(choices(school(), 'series', NaN).rooms.length, 0)
  const malformed = school(); malformed.setup.calendarPolicy[0].values.policy = '{"series":null}'
  assert.equal(choices(malformed, 'series', 30).teachers.length, 0)
  assert.equal(choices(malformed, 'series', 30).rooms.length, 0)
})
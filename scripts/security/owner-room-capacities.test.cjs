/* eslint-disable @typescript-eslint/no-require-imports -- Offline owner capacity retrofit contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const load = () => createHarness().load('beta-source/lib/owner-room-capacities.ts')
const fixture = () => ({ locations: [{ id: 'location', values: { name: 'Headliner Music Academy' }, rooms: [
  { id: 'stable-id', name: 'Kids n Keys', capacity: '8', serviceIds: ['tiny'], conferenceUrl: 'https://example.invalid' },
  { id: 'performance', name: 'Performance Room', capacity: '6', serviceIds: ['drums'] },
  { id: 'unknown', name: 'Custom room', capacity: '2', serviceIds: [] },
] }], teachers: [{ id: 'teacher', values: { private: 'unchanged' } }] })
test('owner capacities include the confirmed alias and named-room overrides', () => {
  const { ownerRoomCapacities: rules } = load()
  assert.equal(rules['Kids n Keys'], 10)
  assert.equal(rules['Tiny Keys room'], 10)
  assert.equal(rules['Performance Room'], 30)
  assert.equal(rules['Control Room'], 4)
  for (const name of ['Recording Studio', 'Green Day', 'Maroon 5', 'Rolling Stones', 'Pink Floyd']) assert.equal(rules[name], 6)
  assert.equal(rules['Franz Liszt'], undefined)
})
test('retrofit changes only reviewed capacities and preserves IDs, services, other records and source input', () => {
  const s = fixture(), before = JSON.stringify(s), result = load().upgradeSampleRoomCapacities(s, true)
  assert.equal(JSON.stringify(s), before)
  assert.equal(result.locations[0].rooms[0].capacity, '10')
  assert.equal(result.locations[0].rooms[1].capacity, '30')
  assert.equal(result.locations[0].rooms[0].id, 'stable-id')
  assert.equal(result.locations[0].rooms[0].conferenceUrl, 'https://example.invalid')
  assert.equal(result.locations[0].rooms[0].serviceIds, s.locations[0].rooms[0].serviceIds)
  assert.equal(result.locations[0].rooms[2], s.locations[0].rooms[2])
  assert.equal(result.teachers, s.teachers)
})
test('live tenants and unrelated locations are never backfilled; later edits are not overwritten', () => {
  const { upgradeSampleRoomCapacities: upgrade } = load(), s = fixture()
  assert.equal(upgrade(s, false), s)
  const unrelated = fixture(); unrelated.locations[0].values.name = 'Another school'
  assert.equal(upgrade(unrelated, true).locations[0], unrelated.locations[0])
  const updated = upgrade(s, true); updated.locations[0].rooms[0].capacity = '12'
  assert.equal(upgrade(updated, true), updated)
  assert.equal(upgrade(updated, true).locations[0].rooms[0].capacity, '12')
})
test('new sample onboarding and calendar share the owner capacity settings', () => {
  const h = createHarness(), setup = h.load('beta-source/lib/odeon-demo-setup.ts').createDemoSetup()
  const room = name => setup.locations[0].rooms.find(r => r.name === name)
  assert.equal(room('Kids n Keys').capacity, '10')
  assert.equal(room('Performance Room').capacity, '30')
  assert.equal(room('Control Room').capacity, '4')
  const resources = h.load('beta-source/lib/academy-calendar-booking.ts').roomRecords(setup)
  assert.equal(resources.find(r => r.name === 'Kids n Keys').capacity, '10')
  const booking = h.load('beta-source/lib/academy-calendar-booking.ts')
  const kidRoom = room('Kids n Keys')
  const context = { setup, data: { students: [], accounts: [], lessons: [], calendarBookings: [] }, groups: [], occurrences: [] }
  const draft = { id: 'capacity-test', kind: 'studio', date: '2026-12-02', time: '12:00', duration: 60, roomId: kidRoom.id, teacherId: '', serviceId: '', studentIds: [], groupId: '', repeat: 'once', requiredCapacity: 11 }
  assert.equal(booking.bookingReason(context, draft), 'The required participant capacity exceeds room capacity.')
  assert.equal(booking.bookingReason(context, { ...draft, requiredCapacity: 10 }), null)
})
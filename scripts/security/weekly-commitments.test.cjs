/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const { projectWeeklyCommitments: project } = h.load('lib/weekly-commitments.ts')
const { resolveBandResources: resolve } = h.load('lib/band-resource-resolution.ts')
const rule = { id: 'class-1', ensemble: 'Test Band', starts_on: '2026-12-01', ends_on: null, weekday: 2, lesson_time: '17:00:00', duration_minutes: 60, teacher_person_id: 'teacher', location_id: 'location', room_id: 'room' }
const policy = () => ({ version: 1, capacity_unit: 'everyone', series: [], blocks: [], commitments_reviewed_from: '2026-12-01', commitments_reviewed_through: '2026-12-31', weekly_commitments: [{ ...rule }] })
test('weekly intent survives horizon extension, regenerates without duplicates and preserves other blocks', () => {
  const p = policy(); p.blocks.push({ id: 'event', start: '2026-12-02T17:00:00', end: '2026-12-02T18:00:00' })
  const first = project(p)
  assert.equal(first.blocks.length, 6); assert.equal(p.blocks.length, 1)
  assert.deepEqual(project(first), first)
  const next = project({ ...first, commitments_reviewed_through: '2027-01-31' })
  assert.equal(next.blocks.length, 10); assert.equal(next.weekly_commitments[0].ends_on, null)
  assert.equal(project({ ...next, weekly_commitments: [{ ...rule, ends_on: '2026-12-08' }] }).blocks.length, 3)
})
test('rejects malformed rules, horizon, midnight and duplicate references', () => {
  for (const patch of [{ weekday: 7 }, { starts_on: '2026-02-30' }, { lesson_time: '23:30:00' }, { duration_minutes: 0 }, { teacher_person_id: '' }, { id: 'bad:reference' }]) {
    assert.throws(() => project({ ...policy(), weekly_commitments: [{ ...rule, ...patch }] }))
  }
  assert.throws(() => project({ ...policy(), commitments_reviewed_through: '2028-01-01' }))
  assert.throws(() => project({ ...policy(), weekly_commitments: [rule, rule] }))
})
test('resource matching reuses approved source IDs; never approves names or occurrence assignments', () => {
  const input = { sourceStaffId: 'source', location: 'School', room: 'One', approved: [{ sourceStaffId: 'source', personId: 'teacher', identityApproved: true }], instructors: [{ id: 'teacher' }], bindings: [{ location_id: 'location', room_id: 'room', calendar_location: 'School', calendar_room: 'One' }] }
  assert.equal(resolve(input).teacher_person_id, 'teacher'); assert.equal(resolve(input).occurrenceAssignmentApproved, false)
  for (const patch of [{ sourceStaffId: 'Noah David Campos' }, { instructors: [] }, { approved: [...input.approved, ...input.approved] }]) assert.equal(resolve({ ...input, ...patch }).teacher_person_id, null)
  assert.equal(resolve({ ...input, bindings: [...input.bindings, ...input.bindings] }).binding, null)
})
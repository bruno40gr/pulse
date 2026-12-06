/* eslint-disable @typescript-eslint/no-require-imports -- Offline explicit commitment contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { datedCommitmentDraft: draft } = createHarness().load('lib/dated-commitment-draft.ts')
function fixture() {
  return { setup: { school: [{ id: 'school', values: { timezone: 'America/Los_Angeles' } }], teachers: [{ id: 'teacher', values: { name: 'Teacher' } }], locations: [{ id: 'location', values: {}, rooms: [{ id: 'room' }] }], calendarPolicy: [{ id: 'policy', values: { other: 'preserved', policy: JSON.stringify({ version: 1, capacity_unit: 'everyone', series: [{ series_id: 'preserve' }], blocks: [], commitments_reviewed_from: '', commitments_reviewed_through: '' }) } }] },
    bindings: [{ location_id: 'location', room_id: 'room', calendar_location: 'School', calendar_room: 'One' }], instructors: [{ id: 'teacher' }], input: { from: '2026-12-01', through: '2026-12-02', confirmed: true, block: { id: 'class-1', start: '2026-12-01T17:00:00', end: '2026-12-01T18:00:00', teacher_person_id: 'teacher', location_id: 'location', room_id: 'room' } } }
}
const run = x => draft(x.setup, x.bindings, x.instructors, x.input)
test('explicit class adds one dated block, preserves series and never mutates input', () => {
  const x = fixture(), before = JSON.stringify(x), result = run(x)
  assert.equal(JSON.stringify(x), before)
  const policy = JSON.parse(result.calendarPolicy[0].values.policy)
  assert.equal(policy.blocks.length, 1)
  assert.equal(policy.series[0].series_id, 'preserve')
  assert.equal(result.calendarPolicy[0].values.other, 'preserved')
  assert.throws(() => run({ ...x, setup: result }), /not overwritten/)
})
test('review dates can be explicitly updated without inventing commitments', () => {
  const x = fixture(); delete x.input.block
  assert.equal(JSON.parse(run(x).calendarPolicy[0].values.policy).blocks.length, 0)
})
test('confirmed weekly classes require both configured resources and keep ongoing intent through horizon changes', () => {
  const x = fixture(); delete x.input.block
  x.input.through = '2026-12-31'
  x.input.weekly = { id: 'weekly-class', ensemble: 'Fictional Band', starts_on: '2026-12-01', ends_on: null, weekday: 2, lesson_time: '17:00:00', duration_minutes: 60, teacher_person_id: 'teacher', location_id: 'location', room_id: 'room' }
  const first = run(x), policy = JSON.parse(first.calendarPolicy[0].values.policy)
  assert.equal(policy.blocks.length, 5)
  assert.equal(policy.weekly_commitments[0].ends_on, null)
  assert.throws(() => run({ ...x, setup: first }), /new weekly class/)
  const next = run({ ...x, setup: first, input: { from: x.input.from, through: '2027-01-31', confirmed: true } })
  assert.equal(JSON.parse(next.calendarPolicy[0].values.policy).blocks.length, 9)
  for (const patch of [{ bindings: [] }, { instructors: [] }, { setup: { ...x.setup, teachers: [] } }]) assert.throws(() => run({ ...x, ...patch }))
})
test('invalid dates, unconfirmed review and unresolved resources fail closed', () => {
  for (const mutate of [x => x.input.confirmed = false, x => x.input.from = '2026-02-30', x => x.input.through = '2026-11-30', x => x.input.block.end = x.input.block.start,
    x => x.input.block.start = '2026-12-01T17:00:30', x => x.input.block.end = '2026-12-03T18:00:00', x => x.bindings = [], x => x.bindings.push(x.bindings[0]),
    x => x.instructors = [], x => x.setup.teachers = [], x => x.setup.school[0].values.timezone = '', x => x.setup.calendarPolicy = [],
    x => { x.input.block.teacher_person_id = ''; x.input.block.room_id = '' }]) {
    const x = fixture(); mutate(x); assert.throws(() => run(x))
  }
})
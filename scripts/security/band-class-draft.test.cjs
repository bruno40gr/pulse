/* eslint-disable @typescript-eslint/no-require-imports -- Offline class contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness(), { bandClassDraft, changeBandClassDraft } = h.load('lib/band-class-draft.ts')
const { projectWeeklyCommitments } = h.load('lib/weekly-commitments.ts')
const { bandClassReservations } = h.load('lib/band-class-reservations.ts')
const rule = { id: 'class', ensemble: 'Test Band', starts_on: '2026-12-01', ends_on: null, weekday: 2, lesson_time: '17:00:00', duration_minutes: 60, teacher_person_id: 'teacher', location_id: 'location', room_id: 'room' }
const choices = [{ enrollment_id: 'enrollment', person_id: 'person', ensemble: 'Test Band', name: 'Student' }]
const bindings = [{ location_id: 'location', room_id: 'room', calendar_location: 'School', calendar_room: 'One' }]
function setup(r = rule) { return { services: [{ id: 'band', values: {} }], calendarPolicy: [{ id: 'policy', values: { policy: JSON.stringify(projectWeeklyCommitments({ version: 1, capacity_unit: 'everyone', series: [], blocks: [], commitments_reviewed_from: '2026-12-01', commitments_reviewed_through: '2026-12-31', weekly_commitments: [r] })) } }] } }
const replacement = () => ({ ...rule, service_id: 'band', members: [{ enrollment_id: 'enrollment', person_id: 'person', from: '2026-12-08', through: '2026-12-22' }], cancelled_dates: ['2026-12-15'] })
const input = r => ({ id: 'class', expected: JSON.stringify(rule), confirmed: true, replacement: r })
test('existing enrollment joins exact ensemble with dated student protection; cancellations and last dates release only intended times', () => {
  const original = setup(), result = bandClassDraft(original, choices, bindings, input(replacement()))
  const p = JSON.parse(result.calendarPolicy[0].values.policy), blocks = bandClassReservations(p)
  assert.equal(blocks.length, 4)
  assert.deepEqual(blocks.filter(b => b.person_ids?.includes('person')).map(b => b.start.slice(0, 10)), ['2026-12-08', '2026-12-22'])
  assert.equal(JSON.parse(original.calendarPolicy[0].values.policy).blocks.length, 5)
})
test('stale confirmations, wrong ensemble, missing binding/service and rewriting history fail closed', () => {
  for (const patch of [{ confirmed: false }, { expected: '{}' }, { replacement: { ...replacement(), ensemble: 'Other' } }, { replacement: { ...replacement(), teacher_person_id: 'other' } }, { replacement: { ...replacement(), service_id: '' } }]) assert.throws(() => bandClassDraft(setup(), choices, bindings, { ...input(replacement()), ...patch }))
  assert.throws(() => bandClassDraft(setup(), [{ ...choices[0], ensemble: 'Other' }], bindings, input(replacement())))
  assert.throws(() => bandClassDraft(setup(), choices, [], input(replacement())))
  const old = replacement()
  assert.throws(() => bandClassDraft(setup(old), choices, bindings, { ...input({ ...old, members: [] }), expected: JSON.stringify(old) }), /history/)
})
test('cancel dates must be actual class dates and membership dates must be valid', () => {
  for (const patch of [{ cancelled_dates: ['2026-12-02'] }, { cancelled_dates: ['2026-12-01', '2026-12-01'] }, { members: [{ ...replacement().members[0], from: '2026-02-30' }] }]) assert.throws(() => projectWeeklyCommitments(JSON.parse(setup({ ...replacement(), ...patch }).calendarPolicy[0].values.policy)))
})
function changeSetup(r) { return { ...setup(r), teachers: [{ id: 'teacher', values: {} }, { id: 'other-teacher', values: {} }] } }
const move = (r, patch = {}) => ({ id: 'class', expected: JSON.stringify(r), confirmed: true, scope: 'occurrence', date: '2026-12-08', replacement: { id: 'moved', starts_on: '2026-12-09', lesson_time: '18:00:00', duration_minutes: 60, teacher_person_id: 'other-teacher', location_id: 'location', room_id: 'room' }, ...patch })
test('one-class move retains history and transfers the original-date roster in one draft', () => {
  const old = { ...replacement(), cancelled_dates: [] }, original = changeSetup(old)
  const result = changeBandClassDraft(original, choices, bindings, move(old)), p = JSON.parse(result.calendarPolicy[0].values.policy)
  assert.equal(p.weekly_commitments.length, 2)
  assert.deepEqual(p.weekly_commitments[0].cancelled_dates, ['2026-12-08'])
  assert.deepEqual(p.weekly_commitments[1].members, [{ enrollment_id: 'enrollment', person_id: 'person', from: '2026-12-09', through: '2026-12-09' }])
  const blocks = bandClassReservations(p)
  assert.equal(blocks.some(b => b.start === '2026-12-08T17:00:00'), false)
  assert.equal(blocks.find(b => b.start === '2026-12-09T18:00:00').person_ids[0], 'person')
  assert.deepEqual(original, changeSetup(old), 'No mutation before the revision-bound save')
})
test('future replacement retains earlier classes and transfers future joins and leave dates', () => {
  const old = { ...replacement(), cancelled_dates: [], members: [{ ...replacement().members[0], from: '2026-12-15' }] }
  const result = changeBandClassDraft(changeSetup(old), choices, bindings, move(old, { scope: 'future', date: '2026-12-08' }))
  const p = JSON.parse(result.calendarPolicy[0].values.policy), [retained, next] = p.weekly_commitments
  assert.equal(retained.ends_on, '2026-12-07'); assert.equal(next.ends_on, null)
  assert.equal(next.members[0].from, '2026-12-15'); assert.equal(next.members[0].through, '2026-12-22')
  assert.equal(p.blocks.filter(b => b.id.startsWith('weekly:class:')).length, 1)
  assert.equal(p.blocks.filter(b => b.id.startsWith('weekly:moved:')).length, 4)
})
test('moves refuse stale or unconfirmed review, wrong original date, missing resources, duplicate references and out-of-horizon replacements', () => {
  const old = { ...replacement(), cancelled_dates: [] }
  for (const patch of [{ confirmed: false }, { expected: '{}' }, { date: '2026-12-02' }, { replacement: { ...move(old).replacement, starts_on: '2027-02-01' } }, { replacement: { ...move(old).replacement, id: 'class' } }, { replacement: { ...move(old).replacement, teacher_person_id: 'unknown' } }]) assert.throws(() => changeBandClassDraft(changeSetup(old), choices, bindings, move(old, patch)))
  assert.throws(() => changeBandClassDraft(changeSetup(old), choices, [], move(old)))
  assert.throws(() => changeBandClassDraft(changeSetup(old), [], bindings, move(old)))
  assert.throws(() => changeBandClassDraft(changeSetup(replacement()), choices, bindings, move(replacement(), { scope: 'future' })), /cancelled dates/)
})
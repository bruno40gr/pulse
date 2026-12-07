/* eslint-disable @typescript-eslint/no-require-imports -- Enrolment list contract. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const { enrollmentDraftRow } = h.load('lib/enrollment/enrollment-draft-rows.ts')

const draft = (student, step = 1, completedAt) => ({ id: 'd1', revision: 3, updated_at: '2026-12-07T10:00:00Z', record: { step, completedAt, draft: { student } } })

test('a draft says whose it is, where it stopped, and whether it is finished', () => {
  const row = enrollmentDraftRow(draft({ firstName: 'Ada', lastName: 'Lovelace' }, 2))
  assert.equal(row.student, 'Ada Lovelace')
  assert.equal(row.step, 'Times')
  assert.equal(row.status, 'In progress')
  assert.equal(row.updatedAt, '2026-12-07T10:00:00Z')
})

test('a draft with nobody chosen yet still appears - it is work in progress, not noise', () => {
  const row = enrollmentDraftRow({ id: 'd2', record: { draft: { student: null, contact: null } } })
  assert.equal(row.student, 'No student chosen yet')
  assert.equal(row.step, 'Student')
})

test('the contact stands in until a student is chosen', () => {
  assert.equal(enrollmentDraftRow({ id: 'd3', record: { step: 0, draft: { student: null, contact: { firstName: 'Grace', lastName: 'Hopper' } } } }).student, 'Grace Hopper')
})

test('a step index outside the flow is clamped, never shown raw', () => {
  assert.equal(enrollmentDraftRow(draft({ firstName: 'A', lastName: 'B' }, 99)).step, 'Pricing & payment')
  assert.equal(enrollmentDraftRow(draft({ firstName: 'A', lastName: 'B' }, -4)).step, 'Student')
})

test('a completed draft reads as completed', () => {
  assert.equal(enrollmentDraftRow(draft({ firstName: 'A', lastName: 'B' }, 3, '2026-12-07T11:00:00Z')).status, 'Completed')
})

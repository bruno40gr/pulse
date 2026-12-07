/* eslint-disable @typescript-eslint/no-require-imports -- Enrolment list contract. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const { enrollmentDraftRow } = h.load('lib/enrollment/enrollment-draft-rows.ts')

const lesson = (overrides = {}) => ({ id: 'l1', instrument: 'Piano', service: 'Private', teacher: 'Jordan Vale', day: '1', time: '16:00', start: '2026-12-08', duration: '30', frequency: 'weekly', ...overrides })
const draft = (student, overrides = {}) => ({
  id: 'd1', revision: 3, updated_at: '2026-12-07T10:00:00Z',
  record: { step: 1, reviewedSteps: [0], draft: { student, contact: null, additionalStudents: [], lessons: [lesson()], payment: 'later' }, ...overrides },
})

test('a row names the people, what is being booked, and how far it got', () => {
  const row = enrollmentDraftRow(draft({ firstName: 'Ada', lastName: 'Lovelace' }))
  assert.equal(row.people, 'Ada Lovelace')
  assert.equal(row.format, 'Private')
  assert.equal(row.service, 'Piano')
  assert.equal(row.payment.label, 'Unpaid')
  assert.equal(row.payment.settled, false)
  assert.equal(row.progress.steps.map(step => step.label).join(', '), 'Student, Lessons, Times, Pricing & payment')
  assert.equal(row.progress.current, row.progress.steps.findIndex(step => !step.complete), 'the first unfinished step')
  assert.equal(row.complete, false)
  assert.equal(row.updatedAt, '2026-12-07T10:00:00Z')
})

test('the contact stands in until a student is chosen', () => {
  const row = enrollmentDraftRow({ id: 'd3', record: { step: 0, draft: { student: null, contact: { firstName: 'Grace', lastName: 'Hopper' }, additionalStudents: [], lessons: [] } } })
  assert.equal(row.people, 'Grace Hopper')
})

test('a draft with nobody and nothing chosen still appears, described rather than blank', () => {
  const row = enrollmentDraftRow({ id: 'd2', record: { step: 0, draft: { student: null, contact: null, additionalStudents: [], lessons: [] } } })
  assert.equal(row.people, 'Unnamed enrollment')
  assert.equal(row.format, '—')
  assert.equal(row.service, '—')
})

test('several lessons list each distinct service and instrument once', () => {
  const row = enrollmentDraftRow(draft({ firstName: 'Ada', lastName: 'Lovelace' }, {
    draft: { student: { firstName: 'Ada', lastName: 'Lovelace' }, contact: null, additionalStudents: [], lessons: [lesson(), lesson({ instrument: 'Piano' }), lesson({ instrument: 'Voice', service: 'Group' })], payment: 'later' },
  }))
  assert.equal(row.format, 'Private, Group')
  assert.equal(row.service, 'Piano, Voice')
})

test('progress stops at the first unreviewed step, whatever index is stored', () => {
  const row = enrollmentDraftRow(draft({ firstName: 'A', lastName: 'B' }, { step: 9, reviewedSteps: [0, 1, 2] }))
  assert.equal(row.progress.steps.length, 4)
  assert.ok(row.progress.current >= 0 && row.progress.current < 4, 'the current step is a real step, never a raw stored index')
  assert.equal(row.progress.current, row.progress.steps.findIndex(step => !step.complete))
})

test('a completed draft reads as booked and paid', () => {
  const row = enrollmentDraftRow(draft({ firstName: 'A', lastName: 'B' }, { completedAt: '2026-12-07T11:00:00Z', paymentStatus: 'paid' }))
  assert.equal(row.complete, true)
  assert.equal(row.payment.label, 'Paid')
  assert.equal(row.payment.settled, true)
})


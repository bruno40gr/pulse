/* eslint-disable @typescript-eslint/no-require-imports -- Offline recurrence planning fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
// Normalize VM-realm arrays for strict assertions; keep inputs shared to test purity.
const plan = (...args) => JSON.parse(JSON.stringify(createHarness().load('lib/operational-calendar-recurrence.ts').planCalendarRecurrence(...args)))
const slot = (effective_from = '2026-12-01', patch = {}) => ({ effective_from, weekday: 2, lesson_time: '16:30:00', duration_minutes: 30, teacher_person_id: '00000000-0000-0000-0000-000000000004', location: 'School', room: 'Maroon 5', ...patch })
const recurrence = patch => ({ starts_on: '2026-12-01', ends_on: null, cancel_from: null, holds: [], segments: [slot()], ...patch })
const window = { from: '2026-12-01', through: '2026-12-31' }
const dates = rows => rows.map(r => r.original_date)

test('ongoing intent survives successive finite windows without acquiring an end date', () => {
  const r = recurrence(), before = JSON.stringify(r)
  assert.deepEqual(dates(plan(r, window, [])), ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29'])
  assert.deepEqual(dates(plan(r, { from: '2027-01-01', through: '2027-01-31' }, [])), ['2027-01-05', '2027-01-12', '2027-01-19', '2027-01-26'])
  assert.equal(JSON.stringify(r), before)
  assert.equal(r.ends_on, null)
})
test('recurrence remains usable many years after its original start', () => {
  const rows = plan(recurrence(), { from: '2040-01-01', through: '2040-01-31' }, [])
  assert.ok(rows.length >= 4)
  assert.ok(rows.every(r => new Date(r.original_date).getUTCDay() === 2))
})
test('explicit subscription end date is inclusive, without generating beyond it', () => {
  assert.deepEqual(dates(plan(recurrence({ ends_on: '2026-12-15' }), window, [])), ['2026-12-01', '2026-12-08', '2026-12-15'])
  assert.deepEqual(plan(recurrence({ ends_on: '2026-12-15' }), { from: '2027-01-01', through: '2027-01-31' }, []), [])
})
test('cancellation prevents lessons on or crossing its boundary', () => {
  for (const time of ['16:00:00', '16:30:00', '16:45:00']) assert.deepEqual(dates(plan(recurrence({ cancel_from: `2026-12-15T${time}` }), window, [])), ['2026-12-01', '2026-12-08'])
  assert.deepEqual(dates(plan(recurrence({ cancel_from: '2026-12-15T17:00:00' }), window, [])), ['2026-12-01', '2026-12-08', '2026-12-15'])
})
test('holds exclude overlapping lessons and resume automatically after exclusive end', () => {
  const r = recurrence({ holds: [{ starts_at: '2026-12-08T16:45:00', ends_at: '2026-12-22T16:30:00' }] })
  assert.deepEqual(dates(plan(r, window, [])), ['2026-12-01', '2026-12-22', '2026-12-29'])
  assert.equal(r.ends_on, null)
})
test('adjacent holds do not exclude a lesson they do not overlap', () => {
  const r = recurrence({ holds: [{ starts_at: '2026-12-01T16:00:00', ends_at: '2026-12-01T16:30:00' }, { starts_at: '2026-12-01T17:00:00', ends_at: '2026-12-01T18:00:00' }] })
  assert.equal(plan(r, window, [])[0].original_date, '2026-12-01')
})
test('existing original dates prevent duplicate, cancelled or moved lesson resurrection', () => {
  const first = plan(recurrence(), window, [])
  assert.deepEqual(plan(recurrence(), window, dates(first)), [])
  assert.deepEqual(dates(plan(recurrence(), window, ['2026-12-08', '2026-12-15'])), ['2026-12-01', '2026-12-22', '2026-12-29'])
})
test('later effective segments change only the applicable future weekly rule', () => {
  const r = recurrence({ segments: [slot('2026-12-10', { weekday: 4, lesson_time: '18:00:00', room: 'Green Day' }), slot()] })
  const before = JSON.stringify(r), rows = plan(r, window, [])
  assert.deepEqual(dates(rows), ['2026-12-01', '2026-12-08', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31'])
  assert.equal(rows[2].wall_start, '2026-12-10T18:00:00')
  assert.equal(rows[2].slot.room, 'Green Day')
  rows[0].slot.room = 'Mutation must not escape'
  assert.equal(JSON.stringify(r), before)
})
test('window before enrollment start produces no lessons', () => {
  assert.deepEqual(plan(recurrence(), { from: '2026-11-01', through: '2026-11-30' }, []), [])
})
test('leap day and DST transition dates remain school-local labels, not shifted instants', () => {
  const r = recurrence({ starts_on: '2028-02-29', segments: [slot('2028-02-29')] })
  assert.deepEqual(dates(plan(r, { from: '2028-02-29', through: '2028-03-14' }, [])), ['2028-02-29', '2028-03-07', '2028-03-14'])
})
test('malformed lifecycle, holds, segments and existing dates fail closed', () => {
  for (const patch of [{ starts_on: '2026-02-30' }, { ends_on: undefined }, { ends_on: '2026-11-30' }, { cancel_from: 'tomorrow' }, { segments: [] }, { segments: [slot(), slot()] }, { segments: [slot('2026-12-08')] }, { segments: [slot('2026-12-01', { weekday: 7 })] }, { segments: [slot('2026-12-01', { lesson_time: '23:45:00' })] }, { holds: [{ starts_at: '2026-12-08T10:00:00', ends_at: '2026-12-08T09:00:00' }] }]) assert.throws(() => plan(recurrence(patch), window, []))
  assert.throws(() => plan(recurrence(), window, ['2026-02-30']))
})
test('unbounded or reversed generation requests are refused without changing ongoing intent', () => {
  for (const w of [{ from: '2026-12-01', through: '9999-12-31' }, { from: '2026-12-31', through: '2026-12-01' }, { from: '2026-02-30', through: '2026-12-31' }]) assert.throws(() => plan(recurrence(), w, []))
})
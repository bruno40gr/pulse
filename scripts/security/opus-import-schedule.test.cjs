/* eslint-disable @typescript-eslint/no-require-imports -- Isolated schedule calculations. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

const schedule = createHarness().load('lib/opus-import/schedule.ts')

test('the default schedule is twice daily Pacific at 2:05 and 9:05', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(schedule.DEFAULT_IMPORT_SCHEDULE)), {
    enabled: false,
    frequency: 'twice_daily',
    intervalHours: null,
    times: ['14:05', '21:05'],
    timezone: 'America/Los_Angeles',
    autoApply: false,
  })
})

test('twice-daily next run uses Pacific wall time and rolls to the next day', () => {
  const next = schedule.nextImportRun({
    enabled: true,
    frequency: 'twice_daily',
    intervalHours: null,
    times: ['14:05', '21:05'],
    timezone: 'America/Los_Angeles',
  }, new Date('2026-12-03T22:10:00.000Z'))
  assert.equal(next, '2026-12-04T05:05:00.000Z')
})

test('an hourly schedule runs from its start minute', () => {
  const next = schedule.nextImportRun({
    enabled: true,
    frequency: 'interval',
    intervalHours: 1,
    times: ['14:05'],
    timezone: 'America/Los_Angeles',
  }, new Date('2026-12-03T22:10:00.000Z'))
  assert.equal(next, '2026-12-03T23:05:00.000Z')
})

test('the previous run marks when silence begins, and skips a run that has not happened yet', () => {
  const twiceDaily = {
    enabled: true,
    frequency: 'twice_daily',
    intervalHours: null,
    times: ['14:05', '21:05'],
    timezone: 'America/Los_Angeles',
  }
  // 14:10 Pacific: today's first run has just passed.
  assert.equal(schedule.previousImportRun(twiceDaily, new Date('2026-12-03T22:10:00.000Z')), '2026-12-03T22:05:00.000Z')
  // 14:00 Pacific: nothing is due yet today, so yesterday's last run is the reference.
  assert.equal(schedule.previousImportRun(twiceDaily, new Date('2026-12-03T22:00:00.000Z')), '2026-12-03T05:05:00.000Z')
  // 13:00 Pacific: still the previous evening's run.
  assert.equal(schedule.previousImportRun(twiceDaily, new Date('2026-12-03T21:00:00.000Z')), '2026-12-03T05:05:00.000Z')
  assert.equal(schedule.previousImportRun({ ...twiceDaily, enabled: false }), null)
})

test('a disabled or invalid schedule produces no next run', () => {
  assert.equal(schedule.nextImportRun({ ...schedule.DEFAULT_IMPORT_SCHEDULE, enabled: false }), null)
  assert.equal(schedule.normalizeImportSchedule({ frequency: 'hourly', times: ['14:05'] }), null)
  assert.equal(schedule.normalizeImportSchedule({ frequency: 'twice_daily', times: ['14:05'] }), null)
  assert.equal(schedule.normalizeImportSchedule({ frequency: 'daily', times: ['not-a-time'] }), null)
})

test('custom times normalize, deduplicate and sort', () => {
  const normalized = schedule.normalizeImportSchedule({
    enabled: true,
    frequency: 'custom',
    times: ['21:05', '14:05', '21:05'],
    timezone: 'America/Los_Angeles',
  })
  assert.deepEqual(JSON.parse(JSON.stringify(normalized.times)), ['14:05', '21:05'])
})

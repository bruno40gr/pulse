/* eslint-disable @typescript-eslint/no-require-imports -- Offline admin duty assignment rules. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const moduleFile = 'lib/admin-duty-write.ts'
const load = () => createHarness().load(moduleFile)
/** Loaded in another realm; compare plain copies. */
const plain = value => JSON.parse(JSON.stringify(value))

const base = {
  dutyId: 'duty-opening', dutyName: 'Opening', personId: '02004011-c2c7-4ddd-8d63-8372eb40b715',
  locationId: 'loc', date: '2026-12-14', startsAt: '12:00', durationMinutes: 60, repeat: 'once', reason: 'Ana opens Monday',
}

test('a valid assignment parses, and once ends the same day', () => {
  const { parseAssignment } = load()
  const parsed = parseAssignment(base)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.value.throughDate, '2026-12-14')
  assert.equal(parsed.value.reason, 'Ana opens Monday')
})

test('the database limits are explained, not surfaced as constraint names', () => {
  const { parseAssignment } = load()
  const cases = [
    [{ ...base, personId: 'not-a-uuid' }, 'Choose a staff member.'],
    [{ ...base, startsAt: '05:30' }, 'Duties must start after 06:00 and finish by 22:00.'],
    [{ ...base, startsAt: '21:30', durationMinutes: 60 }, 'Duties must start after 06:00 and finish by 22:00.'],
    [{ ...base, durationMinutes: 45 }, 'Choose a duration in 10-minute steps, up to 16 hours.'],
    [{ ...base, durationMinutes: 1020 }, 'Choose a duration in 10-minute steps, up to 16 hours.'],
    [{ ...base, date: '2026-02-30' }, 'Choose a valid date.'],
    [{ ...base, reason: '   ' }, 'Say why this duty is being scheduled.'],
    [{ ...base, repeat: 'weekly', throughDate: '2025-12-01' }, 'The end date cannot be before the start date.'],
    [{ ...base, repeat: 'weekly', throughDate: '2029-01-01' }, 'A weekly duty can run for at most a year.'],
  ]
  for (const [body, message] of cases) assert.equal(parseAssignment(body).error, message, JSON.stringify(body).slice(0, 80))
})

test('only the configured break coverage duty can use 10- or 20-minute slots', () => {
  const { parseAssignment } = load()
  for (const durationMinutes of [10, 20]) {
    const short = { ...base, startsAt: '18:40', durationMinutes }
    assert.equal(parseAssignment(short).error, 'Only break coverage can be shorter than 30 minutes.')
    assert.equal(parseAssignment({ ...short, dutyId: 'duty-cover-break' }).ok, true)
    assert.equal(parseAssignment({ ...short, dutyName: 'Cover Admin Break' }).ok, false)
  }
  assert.equal(parseAssignment({ ...base, startsAt: '18:40', durationMinutes: 40 }).ok, true)
  assert.equal(parseAssignment({ ...base, startsAt: '18:45' }).ok, false)
})

test('weekly placement and promotion of a one-off use the supported horizon; series edits keep their end date', () => {
  const { parseAssignment, dutyRepeatSchedule } = load()
  assert.equal(parseAssignment({ ...base, repeat: 'weekly' }).value.throughDate, '2027-12-13')
  assert.equal(dutyRepeatSchedule(base.date, 'future', { repeat: 'once', through_date: base.date }).throughDate, '2027-12-13')
  const weekly = { repeat: 'weekly', through_date: '2027-04-12' }
  assert.equal(dutyRepeatSchedule(base.date, 'future', weekly).throughDate, '2027-04-12')
  assert.deepEqual(plain(dutyRepeatSchedule(base.date, 'occurrence', weekly)), { repeat: 'once', throughDate: base.date })
})

test('weekly duties land on the same weekday and stop at the end date', () => {
  const { occurrenceDates } = load()
  assert.deepEqual(plain(occurrenceDates('2026-12-14', '2027-01-11', 'weekly')), ['2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04', '2027-01-11'])
  assert.deepEqual(plain(occurrenceDates('2026-12-14', '2026-12-14', 'once')), ['2026-12-14'])
  // A weekly end date that is not on the weekday stops before it.
  assert.deepEqual(plain(occurrenceDates('2026-12-14', '2026-12-27', 'weekly')), ['2026-12-14', '2026-12-21'])
})

test('a weekly series never exceeds the year the table allows', () => {
  const { parseAssignment, occurrenceDates } = load()
  const parsed = parseAssignment({ ...base, repeat: 'weekly', throughDate: '2027-12-13' })
  assert.equal(parsed.ok, true)
  assert.equal(occurrenceDates(parsed.value.date, parsed.value.throughDate, 'weekly').length, 53)
})

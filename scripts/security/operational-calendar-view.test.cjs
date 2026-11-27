/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic browser-contract fixtures only. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
function series() {
  return { id: id(10), revision: 0, timezone: 'America/Los_Angeles', starts_on: '2026-12-01', through_date: '2026-12-31', source_subscription_id: 'synthetic-subscription', source_client_id: 'synthetic-client', source_staff_id: 'synthetic-staff', proposal_sha256: 'a'.repeat(64), segments: [{ effective_from: '2026-12-01', weekday: 3, lesson_time: '17:00:00', duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One' }], occurrences: [{ id: id(30), original_date: '2026-12-02', wall_start: '2026-12-02T17:00:00', duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One', status: 'confirmed', is_exception: false }] }
}
test('operational view rejects incomplete, ambiguous and out-of-horizon records', () => {
  const m = createHarness().load('lib/operational-calendar-view.ts')
  assert.equal(m.validOperationalSeries(series()), true)
  for (const mutate of [s => { s.timezone = 'Invalid/Zone' }, s => { s.occurrences[0].wall_start = '2026-02-30T17:00:00' }, s => { s.occurrences.push(s.occurrences[0]) }, s => { s.segments = [] }, s => { s.occurrences[0].wall_start = '2026-12-02T23:45:00' }, s => { s.occurrences[0].id = undefined }]) {
    const s = series(); mutate(s); assert.equal(m.validOperationalSeries(s), false)
  }
  const preview = series(); delete preview.occurrences[0].id
  assert.equal(m.validOperationalSeries(preview, true), true)
})
test('affected occurrence preview ignores generated UUIDs but includes cancellation, resources and removal', () => {
  const m = createHarness().load('lib/operational-calendar-view.ts'), before = series(), after = series()
  after.occurrences[0].id = id(99)
  assert.equal(m.occurrenceChanges(before, after).length, 0)
  after.occurrences[0].status = 'cancelled'
  assert.equal(m.occurrenceChanges(before, after).length, 1)
  after.occurrences = []
  assert.equal(m.occurrenceChanges(before, after)[0].after, undefined)
})
test('view validates cancellation boundaries and lifecycle-review markers', () => {
  const m = createHarness().load('lib/operational-calendar-view.ts')
  assert.equal(m.validOperationalSeries({ ...series(), cancel_from: '2026-12-09T17:00:00', lifecycle_review: true }), true)
  for (const extra of [{ cancel_from: '2026-02-30T17:00:00' }, { cancel_from: '2026-12-09T17:00:00Z' }, { lifecycle_review: 'true' }]) assert.equal(m.validOperationalSeries({ ...series(), ...extra }), false)
})
test('gateway alone has runtime execute grant; no browser access or direct table mutation grant', () => {
  const sql = readFileSync(resolve(__dirname, '../../supabase/migrations/202611240004_operational_calendar_gateway.sql'), 'utf8')
  assert.match(sql, /SECURITY DEFINER SET search_path = pg_catalog, public/)
  assert.equal((sql.match(/GRANT EXECUTE/g) || []).length, 1)
  assert.doesNotMatch(sql, /GRANT .* TO (?:anon|authenticated)|GRANT .* ON (?:TABLE|public\.operational_calendar_series)/)
  assert.match(sql, /r\.key = 'owner'/)
  assert.match(sql, /Ambiguous or nonexistent calendar wall time/)
})
/* eslint-disable @typescript-eslint/no-require-imports -- Offline exact-source matching fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const load = () => createHarness().load('lib/operational-availability-exception.ts')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const fixture = () => {
  const approval = { version: 1, tenant_id: id(1), enrollment_id: id(2), student_id: id(3), teacher_person_id: id(4), source_subscription_id: 'subscription', source_client_id: 'client', source_staff_id: 'staff', service_id: 'piano', location_id: 'location', room_id: 'room', timezone: 'America/Los_Angeles', weekday: 2, lesson_time: '15:00:00', duration_minutes: 30, effective_from: '2026-12-01', through_date: '2026-12-29', revision: 2, approved_by_membership_id: id(5), reason: 'Preserve reviewed existing pupil time', revoked: false }
  const slot = { ...approval, date: '2026-12-01', enrollment_status: 'active', source_status: 'active', service_format: 'private', existing_source_enrollment: true }
  return { approval, slot }
}
test('exact active existing pupil slot matches without mutating approval or slot', () => {
  const { approval, slot } = fixture(), before = JSON.stringify({ approval, slot })
  assert.equal(load().matchesExistingPupilAvailabilityException(approval, slot, 2), true)
  assert.equal(JSON.stringify({ approval, slot }), before)
})
test('other pupils, sources, resources and times never inherit the exception', () => {
  const m = load()
  for (const key of ['tenant_id', 'enrollment_id', 'student_id', 'teacher_person_id', 'source_subscription_id', 'source_client_id', 'source_staff_id', 'service_id', 'location_id', 'room_id', 'timezone', 'lesson_time', 'duration_minutes']) {
    const { approval, slot } = fixture()
    slot[key] = key === 'duration_minutes' ? 60 : 'different'
    assert.equal(m.matchesExistingPupilAvailabilityException(approval, slot, 2), false, key)
  }
})
test('new, inactive, pending and shared enrollments fail closed', () => {
  const m = load()
  for (const patch of [{ existing_source_enrollment: false }, { enrollment_status: 'pending' }, { source_status: 'pending' }, { enrollment_status: 'ended' }, { service_format: 'semi' }, { service_format: 'group' }]) {
    const { approval, slot } = fixture()
    assert.equal(m.matchesExistingPupilAvailabilityException(approval, { ...slot, ...patch }, 2), false)
  }
})
test('revocation, stale revision, weekday and horizon mismatches deny', () => {
  const m = load(), { approval, slot } = fixture()
  assert.equal(m.matchesExistingPupilAvailabilityException({ ...approval, revoked: true }, slot, 2), false)
  assert.equal(m.matchesExistingPupilAvailabilityException(approval, slot, 3), false)
  for (const date of ['2026-11-24', '2027-01-05', '2026-12-02', '2026-02-30']) assert.equal(m.matchesExistingPupilAvailabilityException(approval, { ...slot, date }, 2), false)
  assert.equal(m.matchesExistingPupilAvailabilityException(approval, { ...slot, date: '2026-12-29' }, 2), true)
})
test('strict approval contract rejects missing, extra, malformed and unbounded data', () => {
  const m = load(), { approval } = fixture()
  const missing = { ...approval }; delete missing.reason
  for (const value of [null, [], missing, { ...approval, bypass_conflicts: true }, { ...approval, tenant_id: '*' }, { ...approval, reason: ' ' }, { ...approval, timezone: 'not/a/zone' }, { ...approval, duration_minutes: 0 }, { ...approval, weekday: 7 }, { ...approval, revision: -1 }, { ...approval, revoked: 'false' }, { ...approval, lesson_time: '23:45:00' }, { ...approval, through_date: '2028-12-01' }, { ...approval, effective_from: '2026-02-30' }]) assert.equal(m.existingPupilAvailabilityException(value), null)
})
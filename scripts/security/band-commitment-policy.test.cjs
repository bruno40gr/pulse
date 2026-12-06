/* eslint-disable @typescript-eslint/no-require-imports -- Offline policy integration contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const h = createHarness()
const { reviewBandCommitments } = h.load('lib/band-commitment-review.ts')
const { bandCommitmentPolicy: adapt, bandCommitmentEvidence: evidence } = h.load('lib/band-commitment-policy.ts')
const { nativeAvailability } = h.load('lib/enrollment/native-enrollment.ts')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
function fixture() {
  const review = reviewBandCommitments(`Id,Client Id,Primary Staff Id,Primary Staff Name,Service Name,Plan Name,Status,Class,Location\n${id(1)},${id(2)},${id(3)},Teacher,Band (60 min),Monthly,Active,Ensemble,School\n`,
    `Id,Client Id,Service Name,Appt/Class Name,Start Date,Staff Name,Location,Room,Attendance\n${id(4)},${id(2)},Band (60 min),Ensemble,12/1/2026 5:00 PM,Substitute,School,One,Attended\n${id(4)},${id(5)},Band (60 min),Ensemble,12/1/2026 5:00 PM,Substitute,School,One,No show\n`)
  return { review, policy: { version: 1, capacity_unit: 'everyone', commitments_reviewed_from: '2026-12-01', commitments_reviewed_through: '2026-12-01', series: [], blocks: [] },
    setup: { school: [{ id: 'school', values: { timezone: 'America/Los_Angeles' } }], teachers: [{ id: id(6), values: { name: 'Reviewed Teacher' } }], locations: [{ id: 'location', values: { name: 'School' }, rooms: [{ id: 'room', name: 'One', capacity: '6', serviceIds: [] }] }] },
    bindings: [{ location_id: 'location', room_id: 'room', calendar_location: 'School', calendar_room: 'One' }], identities: [{ personId: id(6), sourceStaffId: id(7), identityApproved: true }],
    assignments: [{ sourceOccurrenceId: id(4), evidence: evidence(review.sharedSessions.sessions[0]), teacherPersonId: id(6), sourceStaffId: id(7) }], reviewedTimezone: 'America/Los_Angeles' }
}
test('draft preserves policy and adds one block for the shared occurrence, idempotently', () => {
  const input = fixture(), before = JSON.stringify(input)
  input.policy.blocks.push({ id: 'outside', start: '2026-12-01T09:00:00', end: '2026-12-01T10:00:00', teacher_person_id: id(6), location_id: 'location', room_id: 'room' })
  const original = JSON.stringify(input), result = adapt(input)
  assert.equal(JSON.stringify(input), original)
  assert.notEqual(original, before)
  assert.equal(result.policy.blocks.length, 2)
  assert.equal(result.policy.blocks[1].teacher_person_id, id(6), 'Explicit substitute assignment, not subscription primary staff')
  assert.equal(result.saved, false)
  assert.equal(result.recurringScheduleApproved, false)
  assert.equal(adapt({ ...input, policy: result.policy }).policy.blocks.length, 2)
})
test('missing, ambiguous, stale or unapproved mappings refuse the entire draft', () => {
  const mutations = [x => x.assignments = [], x => x.assignments.push(x.assignments[0]), x => x.assignments[0].evidence = 'stale',
    x => x.identities[0].identityApproved = false, x => x.identities.push(x.identities[0]), x => x.assignments[0].sourceStaffId = id(9),
    x => x.bindings = [], x => x.bindings.push(x.bindings[0]), x => x.setup.teachers = [], x => x.setup.locations[0].rooms = [],
    x => x.reviewedTimezone = 'UTC', x => x.policy.commitments_reviewed_through = '', x => x.review.sharedSessions.sessions[0].intervalUsable = false,
    x => x.review.sharedSessions.sessions[0].participants[0].attendance = 'Changed',
    x => x.review.sharedSessions.sessions[0].wallEnd = '2026-12-01T20:00:00']
  for (const mutate of mutations) {
    const input = fixture(); mutate(input); const before = JSON.stringify(input)
    assert.throws(() => adapt(input)); assert.equal(JSON.stringify(input), before)
  }
})
test('never expands reviewed dates or replaces a differing existing commitment', () => {
  const input = fixture()
  input.policy.commitments_reviewed_from = input.policy.commitments_reviewed_through = '2026-12-02'
  input.assignments = []
  const result = adapt(input)
  assert.equal(result.policy.blocks.length, 0)
  assert.deepEqual(Array.from(result.outsideWindow), [id(4)])
  const other = fixture(), first = adapt(other)
  first.policy.blocks[0].end = '2026-12-01T19:00:00'
  assert.throws(() => adapt({ ...other, policy: first.policy }), /differs/)
})
test('existing enrollment availability consumes the draft to protect teacher and room, not future recurrence', () => {
  const result = adapt(fixture())
  const teacher = id => ({ id, name: 'Teacher', instruments: ['Piano'], values: { availability: '[{"day":1,"from":540,"to":1260}]' } })
  const school = { starts_on: '2026-12-01', through_date: '2026-12-08', blocks: result.policy.blocks, teachers: [teacher(id(6)), teacher(id(8))], occurrences: [], rooms: [{ room_id: 'room', location_id: 'location', capacity: 6, service_ids: ['piano'] }, { room_id: 'other', location_id: 'location', capacity: 6, service_ids: ['piano'] }] }
  const lesson = { instrument: 'Piano', serviceId: 'piano', roomId: 'room', duration: 30 }
  assert.equal(nativeAvailability(school, '2026-12-01', '17:30', lesson).length, 0)
  assert.deepEqual(Array.from(nativeAvailability(school, '2026-12-01', '17:30', { ...lesson, roomId: 'other' }), t => t.id), [id(8)])
  assert.equal(nativeAvailability(school, '2026-12-01', '18:00', lesson).length, 2)
  assert.equal(nativeAvailability(school, '2026-12-08', '17:30', lesson).length, 2)
})
test('approved identity names cannot supply an occurrence assignment or extend a historical class', () => {
  const input = fixture()
  input.identities[0].sourceName = 'Substitute'
  input.identities[0].displayName = 'Substitute'
  input.assignments = []
  assert.throws(() => adapt(input), /occurrence assignment/)
  const fresh = fixture()
  fresh.policy.commitments_reviewed_through = '2026-12-31'
  const result = adapt(fresh)
  assert.equal(result.policy.blocks.length, 1)
  assert.equal(result.policy.blocks[0].start, '2026-12-01T17:00:00')
  assert.equal(result.policy.commitments_reviewed_through, '2026-12-31')
})
test('draft fits the existing owner onboarding save envelope without a new writer', async () => {
  const input = fixture(), result = adapt(input), gateway = createHarness()
  gateway.setScenario({ env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true' }, authUser: { id: 'auth' }, fixtures: {
    tenants: [{ id: HEAD }], tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner-role', status: 'active' }], roles: [{ id: 'owner-role', tenant_id: HEAD, key: 'owner' }],
  }, rpcResult: ({ payload }) => ({ data: { revision: payload.p_revision + 1 }, error: null }) })
  const setup = { ...input.setup, calendarPolicy: [{ id: 'calendar-policy', values: { policy: JSON.stringify(result.policy) } }] }
  const response = await gateway.load('app/api/academy/operational-onboarding/route.ts').PUT(new Request(`https://synthetic.invalid/api/academy/operational-onboarding?tenant=${HEAD}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: 3, setup }),
  }))
  assert.equal(response.status, 200)
  const writes = gateway.getQueries().filter(q => q.operation === 'rpc')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].table, 'operational_onboarding_gateway')
  assert.equal(writes[0].payload.p_revision, 3)
  assert.equal(writes[0].payload.p_tenant, HEAD)
  assert.equal(JSON.parse(writes[0].payload.p_setup.calendarPolicy[0].values.policy).blocks.length, 1)
})
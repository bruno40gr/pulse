/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic first-save contract. */
const test = require('node:test'), assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const { bandSchoolInitialization, blankBandSchoolInputs } = createHarness().load('lib/band-school-initialization.ts')
const teacher = '10000000-0000-0000-0000-000000000001'
const instructors = [{ id: teacher, name: 'Fictional Teacher' }]
const input = () => ({ school: 'Fictional School', timezone: 'America/Los_Angeles', from: '2026-12-01', through: '2026-12-31', service: 'Reviewed Band', duration: '60', level: 'Reviewed Level', location: 'Fictional Location', room: 'Fictional Room', capacity: '4', calendarLocation: 'Reviewed Location', calendarRoom: 'Reviewed Room', teacher, weekday: '2', opens: '09:00', closes: '18:00' })
test('initial school draft has no prefilled real identities or sample records', () => {
  assert.ok(Object.values(blankBandSchoolInputs).every(value => value === ''))
  const setup = bandSchoolInitialization(input(), instructors)
  assert.equal(setup.teachers[0].id, teacher)
  assert.equal(setup.locations[0].rooms[0].capacity, '4')
  assert.equal(setup.locations[0].rooms[0].calendarRoom, 'Reviewed Room')
  const policy = JSON.parse(setup.calendarPolicy[0].values.policy)
  assert.deepEqual(policy.blocks, []); assert.deepEqual(policy.series, []); assert.deepEqual(policy.weekly_commitments, [])
  assert.equal(setup.snapshot, undefined)
})
test('every first-save field is explicit and invalid identities/dates/hours/capacity are refused', () => {
  for (const key of Object.keys(blankBandSchoolInputs)) assert.throws(() => bandSchoolInitialization({ ...input(), [key]: '' }, instructors))
  for (const patch of [{ timezone: 'Mars/Unknown' }, { from: '2026-02-30' }, { through: '2028-01-01' }, { capacity: '1' }, { capacity: '4.5' }, { duration: '0' }, { teacher: 'unknown' }, { weekday: '7' }, { opens: '20:00', closes: '09:00' }]) assert.throws(() => bandSchoolInitialization({ ...input(), ...patch }, instructors))
  assert.throws(() => bandSchoolInitialization(input(), []))
  assert.throws(() => bandSchoolInitialization(input(), [...instructors, ...instructors]))
})
test('first-save payload passes only the owner-bound existing endpoint and never a native enrollment writer', async () => {
  const setup = bandSchoolInitialization(input(), instructors)
  for (const owner of [true, false]) {
    const h = createHarness()
    h.setScenario({ env: { ENABLE_BAND_CLASS_MEMBERSHIPS: 'true', ENABLE_CONNECTED_SCHOOL_ONBOARDING: 'true' }, authUser: { id: 'auth' }, fixtures: { tenants: [{ id: HEAD }], tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'role', status: 'active' }], roles: [{ id: 'role', tenant_id: HEAD, key: owner ? 'owner' : 'staff' }] }, rpcResult: ({ payload }) => ({ data: { revision: payload.p_revision + 1 }, error: null }) })
    const response = await h.load('app/api/academy/operational-onboarding/route.ts').PUT(new Request(`https://synthetic.invalid/api/academy/operational-onboarding?tenant=${HEAD}`, { method: 'PUT', body: JSON.stringify({ revision: 0, setup }) }))
    assert.equal(response.status, owner ? 200 : 403)
    const writes = h.getQueries().filter(q => q.operation === 'rpc')
    assert.equal(writes.length, owner ? 1 : 0)
    if (owner) assert.equal(writes[0].table, 'operational_onboarding_gateway')
  }
})
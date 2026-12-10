/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const event = '00000000-0000-0000-0000-000000000050'
const student = '00000000-0000-0000-0000-000000000040'
function setup() {
  const h = createHarness()
  h.setScenario({ authUser: { id: 'auth' }, env: { ENABLE_OPERATIONAL_EVENTS: 'true' }, fixtures: {
    tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
    roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
  }, rpcResults: { operational_event_roster: { event: { id: event }, students: [] } } })
  return { h, route: h.load('app/api/academy/events/roster/route.ts') }
}
const request = (status, headers = {}) => new Request(`http://synthetic.invalid/api/academy/events/roster?tenant=${HEAD}&event_id=${event}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ student_id: student, status }),
})
test('participant removal dispatches to the authoritative roster transaction', async () => {
  const { h, route } = setup()
  assert.equal((await route.POST(request('removed'))).status, 200)
  const writes = h.getQueries().filter(query => query.operation === 'rpc')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].table, 'operational_event_roster')
  assert.equal(writes[0].payload.p_status, 'removed')
  assert.equal(writes[0].payload.p_student, student)
})

test('legacy prospect changes and interested changes save the same event interest status', async () => {
  for (const status of ['prospect', 'interested']) {
    const { h, route } = setup()
    assert.equal((await route.POST(request(status))).status, 200)
    assert.equal(h.getQueries().find(query => query.operation === 'rpc').payload.p_status, 'interested')
  }
})
test('participant changes reject cross-origin and invalid actions without writes', async () => {
  const { h, route } = setup()
  assert.equal((await route.POST(request('removed', { origin: 'https://other.invalid' }))).status, 403)
  assert.equal((await route.POST(request('removed', { 'sec-fetch-site': 'cross-site' }))).status, 403)
  assert.equal((await route.POST(request('delete-person'))).status, 400)
  assert.equal(h.getQueries().filter(query => query.operation === 'rpc').length, 0)
})
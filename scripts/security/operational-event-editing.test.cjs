/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const id = '00000000-0000-0000-0000-000000000050'
function setup(error) {
  const h = createHarness()
  const { createEventDraft, eventDraftState } = h.load('lib/events/event-drafts.ts')
  const catalogue = { event_types: [{ id: 'camp', name: 'Camp', description: '', minimum_staff: 0 }], locations: [{ id: 'location', name: 'School', rooms: [] }] }
  const record = createEventDraft(catalogue)
  Object.assign(record.data, { id, name: 'Camp', typeId: 'camp', start: '2027-01-02', end: '2027-01-02', scheduleMode: 'single', price: '0',
    dailySchedule: { days: ['Saturday'], from: '10:00', to: '11:00' }, activities: [{ id: 'all', name: 'Whole event', ages: '', teacher: '', room: '', schedule: '', capacity: 5 }] })
  h.setScenario({ authUser: { id: 'auth' }, env: { ENABLE_OPERATIONAL_EVENTS: 'true' }, fixtures: {
    tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
    roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
    academy_workspaces: [{ tenant_id: HEAD, state: { setup: { eventTypes: [{ id: 'camp', values: { name: 'Camp', enabled: 'Yes' } }],
      locations: [{ id: 'location', values: { name: 'School' }, rooms: [] }] } } }],
  }, rpcResults: { update_operational_event_configuration: { event: { id }, revision: 3 }, check_operational_event_configuration: { available: true } },
  rpcErrors: error ? { update_operational_event_configuration: error } : {} })
  return { h, route: h.load('app/api/academy/events/drafts/route.ts'), state: eventDraftState(record) }
}
const request = (state, extra = {}, headers = {}) => new Request(`http://synthetic.invalid/api/academy/events/drafts?tenant=${HEAD}&draft_id=${id}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ state, revision: 2, complete: true, editing: true, ...extra }),
})
test('saved edits dispatch with the configuration revision and tenant authority', async () => {
  const { h, route, state } = setup()
  assert.equal((await route.POST(request(state))).status, 200)
  const writes = h.getQueries().filter(q => q.operation === 'rpc')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].table, 'update_operational_event_configuration')
  assert.equal(writes[0].payload.p_revision, 2)
  assert.equal(writes[0].payload.p_tenant, HEAD)
})
test('early checks dispatch exclusively to the rollback-only authority', async () => {
  const { h, route, state } = setup()
  assert.equal((await route.POST(request(state, { preflight: true }))).status, 200)
  const writes = h.getQueries().filter(q => q.operation === 'rpc')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].table, 'check_operational_event_configuration')
  assert.equal(writes[0].payload.p_editing, true)
})
test('saved edits reject partial, malformed and cross-origin requests before writes', async () => {
  const { h, route, state } = setup()
  for (const extra of [{ complete: false }, { editing: 'true' }, { preflight: 'true' }]) assert.equal((await route.POST(request(state, extra))).status, 400)
  assert.equal((await route.POST(request(state, {}, { origin: 'https://other.invalid' }))).status, 403)
  assert.equal(h.getQueries().filter(q => q.operation === 'rpc').length, 0)
})
test('saved edits report conflicts and preserve safe database error boundaries', async () => {
  for (const [code, status] of [['P0003', 409], ['23P01', 409], ['42501', 403], ['P0004', 422], ['XX000', 503]]) {
    const { route, state } = setup({ code, message: code === 'P0004' ? 'Capacity cannot be lower than the confirmed participant count.' : 'Private database detail' })
    const response = await route.POST(request(state))
    assert.equal(response.status, status)
    assert.doesNotMatch(await response.text(), /Private database detail/)
  }
})
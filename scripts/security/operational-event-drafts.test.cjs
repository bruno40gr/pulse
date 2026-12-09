/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const id = '00000000-0000-0000-0000-000000000050'
const url = `http://synthetic.invalid/api/academy/events/drafts?tenant=${HEAD}&draft_id=${id}`
const state = { id, name: 'Winter Camp', published: false, image: '/images/services/guitar.jpg', activities: [{ id: 'session', rooms: ['studio', 'hall'] }], dailySchedule: { days: ['Monday', 'Wednesday'], from: '10:00', to: '12:00' }, price: '200', waiver: 'School agreement' }
function setup(overrides = {}) {
  const h = createHarness()
  const scenario = { authUser: { id: 'auth' }, env: { ENABLE_OPERATIONAL_EVENTS: 'true' }, fixtures: {
    tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
    roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
  }, rpcResults: { manage_operational_event_draft: { id, state, revision: 1 } } }
  Object.assign(scenario, overrides)
  h.setScenario(scenario)
  return { h, scenario, route: h.load('app/api/academy/events/drafts/route.ts') }
}
const post = body => new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

test('event drafts retain complete configuration without booking or publishing', async () => {
  const { h, route } = setup()
  assert.equal((await route.POST(post({ state, revision: 0 }))).status, 200)
  assert.equal((await route.GET(new Request(url))).status, 200)
  const calls = h.getQueries().filter(q => q.operation === 'rpc')
  assert.equal(calls.length, 2)
  assert.ok(calls.every(q => q.table === 'manage_operational_event_draft'))
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].payload.p_state)), state)
})

test('draft writes reject publishing, wrong identity, invalid revision and cross-origin requests', async () => {
  const { h, route } = setup()
  for (const body of [{ state: { ...state, published: true }, revision: 0 }, { state: { ...state, id: HEAD }, revision: 0 }, { state, revision: -1 }, { state: [], revision: 0 }]) {
    assert.equal((await route.POST(post(body))).status, 400)
  }
  const request = post({ state, revision: 0 }); request.headers.set('origin', 'https://other.invalid')
  assert.equal((await route.POST(request)).status, 403)
  assert.equal(h.getQueries().filter(q => q.operation === 'rpc').length, 0)
})

test('draft access, stale saves and transport failures remain explicit', async () => {
  const { h, route, scenario } = setup()
  for (const [code, expected] of [['P0002', 404], ['P0003', 409], ['42501', 403], ['XX000', 503]]) {
    h.setScenario({ ...scenario, rpcErrors: { manage_operational_event_draft: { code, message: 'private detail' } } })
    const response = await route.POST(post({ state, revision: 1 }))
    assert.equal(response.status, expected)
    assert.doesNotMatch(await response.text(), /private detail/)
  }
  const disabled = setup({ env: { ENABLE_OPERATIONAL_EVENTS: 'false' } })
  assert.equal((await disabled.route.GET(new Request(url))).status, 404)
  h.setScenario({ ...scenario, authUser: null })
  assert.equal((await route.GET(new Request(url))).status, 401)
})

test('complete editor booking validates configured references and invokes one atomic booking writer', async () => {
  const { h, route, scenario } = setup()
  const { createEventDraft, eventDraftState } = h.load('lib/events/event-drafts.ts')
  const catalogue = { event_types: [{ id: 'camp', name: 'Camp' }], locations: [{ id: 'school', name: 'School', rooms: [{ id: 'studio', name: 'Studio' }] }] }
  const complete = eventDraftState(createEventDraft(catalogue))
  Object.assign(complete, { id, name: 'Winter Camp', typeId: 'camp', start: '2027-01-04', end: '2027-01-11', scheduleMode: 'multiple',
    dailySchedule: { days: ['Monday'], from: '10:00', to: '11:00' } })
  complete.activities[0].room = 'Studio'
  h.setScenario({ ...scenario, fixtures: { ...scenario.fixtures, academy_workspaces: [{ tenant_id: HEAD, state: { setup: {
    eventTypes: [{ id: 'camp', values: { name: 'Camp', enabled: 'Yes' } }], locations: [{ id: 'school', values: { name: 'School' }, rooms: [{ id: 'studio', name: 'Studio' }] }],
  } } }] }, rpcResults: { book_operational_event_draft: { event: { id }, revision: 1 } } })
  const response = await route.POST(post({ state: complete, revision: 0, complete: true }))
  assert.equal(response.status, 200)
  const calls = h.getQueries().filter(q => q.operation === 'rpc')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].table, 'book_operational_event_draft')
  assert.equal(calls[0].payload.p_tenant, HEAD)
  assert.equal(calls[0].payload.p_revision, 0)
  assert.equal(calls[0].payload.p_state.waiver, complete.waiver)
  const before = h.getQueries().length
  assert.equal((await route.POST(post({ state: { ...complete, location: 'Removed' }, revision: 0, complete: true }))).status, 400)
  assert.equal(h.getQueries().slice(before).filter(q => q.operation === 'rpc').length, 0)
})
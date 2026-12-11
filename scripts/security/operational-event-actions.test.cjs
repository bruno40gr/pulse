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
  }, rpcResults: { manage_operational_event_roster: { event: { id: event }, students: [] } } })
  return { h, route: h.load('app/api/academy/events/roster/route.ts') }
}
const request = (status, headers = {}) => new Request(`http://synthetic.invalid/api/academy/events/roster?tenant=${HEAD}&event_id=${event}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ student_id: student, status }),
})
test('roster returns the saved school timezone for attendance reminders', async () => {
  const h = createHarness()
  h.setScenario({ authUser: { id: 'auth' }, env: { ENABLE_OPERATIONAL_EVENTS: 'true' }, fixtures: {
    tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
    roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
    academy_workspaces: [{ tenant_id: HEAD, revision: 1, state: { snapshot: { data: { demoSchool: false } }, setup: { school: [{ id: 'school', values: { timezone: 'America/New_York' } }] } } }],
  }, rpcResults: { manage_operational_event_roster: { event: { id: event }, students: [] } } })
  const route = h.load('app/api/academy/events/roster/route.ts')
  const response = await route.GET(new Request(`http://synthetic.invalid/api/academy/events/roster?tenant=${HEAD}&event_id=${event}`))
  assert.equal(response.status, 200)
  assert.equal((await response.json()).timezone, 'America/New_York')
})
test('participant removal dispatches to the authoritative roster transaction', async () => {
  const { h, route } = setup()
  assert.equal((await route.POST(request('removed'))).status, 200)
  const writes = h.getQueries().filter(query => query.operation === 'rpc')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].table, 'manage_operational_event_roster')
  assert.equal(writes[0].payload.p_changes.status, 'removed')
  assert.equal(writes[0].payload.p_changes.student_id, student)
})

test('legacy prospect changes and interested changes save the same event interest status', async () => {
  for (const status of ['prospect', 'interested']) {
    const { h, route } = setup()
    assert.equal((await route.POST(request(status))).status, 200)
    assert.equal(h.getQueries().find(query => query.operation === 'rpc').payload.p_changes.status, 'interested')
  }
})
test('participant changes reject cross-origin and invalid actions without writes', async () => {
  const { h, route } = setup()
  assert.equal((await route.POST(request('removed', { origin: 'https://other.invalid' }))).status, 403)
  assert.equal((await route.POST(request('removed', { 'sec-fetch-site': 'cross-site' }))).status, 403)
  assert.equal((await route.POST(request('delete-person'))).status, 400)
  assert.equal(h.getQueries().filter(query => query.operation === 'rpc').length, 0)
})
test('session and attendance changes preserve omitted registration status', async () => {
  const { h, route } = setup()
  h.setScenario({ authUser: { id: 'auth' }, env: { ENABLE_OPERATIONAL_EVENTS: 'true' }, fixtures: {
    tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
    roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
  }, rpcResults: { manage_operational_event_roster: { event: { id: event }, students: [] } } })
  const req = new Request(`http://synthetic.invalid/api/academy/events/roster?tenant=${HEAD}&event_id=${event}`, {
    method: 'POST', body: JSON.stringify({ student_id: student, session_id: 'music', attended: true }),
  })
  assert.equal((await route.POST(req)).status, 200)
  const rpc = h.getQueries().find(query => query.operation === 'rpc')
  assert.equal(rpc.table, 'manage_operational_event_roster')
  assert.deepEqual(JSON.parse(JSON.stringify(rpc.payload.p_changes)), { action: 'participant', student_id: student, session_id: 'music', attended: true })
})

test('message drafts require valid text and a nonnegative safe revision', async () => {
  const { h, route } = setup()
  for (const body of [{ action: 'message', message: 'Draft', revision: -1 }, { action: 'message', message: 'x'.repeat(20001), revision: 0 },
    { action: 'message', message: 'Draft', revision: '0' }, { student_id: student, attended: 'true' }, { student_id: student, session_id: '' }]) {
    const req = new Request(`http://synthetic.invalid/api/academy/events/roster?tenant=${HEAD}&event_id=${event}`, { method: 'POST', body: JSON.stringify(body) })
    assert.equal((await route.POST(req)).status, 400)
  }
  assert.equal(h.getQueries().filter(query => query.operation === 'rpc').length, 0)
})

test('Beta registration states dispatch through the capacity authority', async () => {
  for (const status of ['awaiting_approval', 'awaiting_payment', 'cancelled']) {
    const { h, route } = setup()
    assert.equal((await route.POST(request(status))).status, 200)
    assert.equal(h.getQueries().find(query => query.operation === 'rpc').payload.p_changes.status, status)
  }
})

test('message saves use revision authority and expose stale draft conflicts safely', async () => {
  for (const conflict of [false, true]) {
    const { h, route } = setup()
    h.setScenario({ authUser: { id: 'auth' }, env: { ENABLE_OPERATIONAL_EVENTS: 'true' }, fixtures: {
      tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
      roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
    }, rpcResults: { manage_operational_event_roster: { event: { id: event }, students: [], message: 'Draft', message_revision: 2 } },
    rpcErrors: conflict ? { manage_operational_event_roster: { code: 'P0003', message: 'Private database details' } } : {} })
    const req = new Request(`http://synthetic.invalid/api/academy/events/roster?tenant=${HEAD}&event_id=${event}`, {
      method: 'POST', body: JSON.stringify({ action: 'message', message: 'Draft', revision: 1 }),
    })
    const response = await route.POST(req)
    assert.equal(response.status, conflict ? 409 : 200)
    assert.equal(h.getQueries().find(query => query.operation === 'rpc').payload.p_changes.revision, 1)
    if (conflict) assert.doesNotMatch(JSON.stringify(await response.json()), /Private database/)
  }
})

test('date and session attendance dispatches its explicit outcome without changing registration', async () => {
  const { h, route } = setup()
  const body = { action: 'attendance', student_id: student, session_id: 'music', date: '2026-12-10', status: 'No-show' }
  const response = await route.POST(new Request(`http://synthetic.invalid/api/academy/events/roster?tenant=${HEAD}&event_id=${event}`, { method: 'POST', body: JSON.stringify(body) }))
  assert.equal(response.status, 200)
  assert.deepEqual(JSON.parse(JSON.stringify(h.getQueries().find(query => query.operation === 'rpc').payload.p_changes)), body)
})

test('attendance rejects missing or invalid dates, sessions and outcomes before dispatch', async () => {
  const { h, route } = setup()
  const valid = { action: 'attendance', student_id: student, session_id: 'music', date: '2026-12-10', status: 'Present' }
  for (const patch of [{ date: '' }, { date: 'tomorrow' }, { session_id: null }, { session_id: '' }, { status: false }, { status: 'confirmed' }, { student_id: 'foreign' }]) {
    const response = await route.POST(new Request(`http://synthetic.invalid/api/academy/events/roster?tenant=${HEAD}&event_id=${event}`, { method: 'POST', body: JSON.stringify({ ...valid, ...patch }) }))
    assert.equal(response.status, 400)
  }
  assert.equal(h.getQueries().filter(query => query.operation === 'rpc').length, 0)
})

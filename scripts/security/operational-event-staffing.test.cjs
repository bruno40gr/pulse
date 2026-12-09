/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic API tests. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const eventId = '00000000-0000-0000-0000-000000000050'
const personId = '00000000-0000-0000-0000-000000000011'
const url = `http://synthetic.invalid/api/academy/events/staffing?tenant=${HEAD}&event_id=${eventId}`
const request = body => new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
function setup() {
  const h = createHarness()
  const scenario = { authUser: { id: 'auth' }, env: { ENABLE_OPERATIONAL_EVENTS: 'true' }, fixtures: {
    tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
    roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
  }, rpcResults: { manage_operational_event_staffing: { assigned: [], revision: 0 } } }
  h.setScenario(scenario)
  return { h, scenario, route: h.load('app/api/academy/events/staffing/route.ts') }
}
test('staffing reads and changes use the multi-instructor authority', async () => {
  const { h, route } = setup()
  assert.equal((await route.GET(new Request(url))).status, 200)
  for (const action of ['assign', 'remove']) assert.equal((await route.POST(request({ action, instructor_id: personId, revision: 0 }))).status, 200)
  const calls = h.getQueries().filter(query => query.operation === 'rpc')
  assert.equal(calls.length, 3)
  assert.ok(calls.every(call => call.table === 'manage_operational_event_staffing' && call.payload.p_tenant === HEAD))
  assert.equal(calls[1].payload.p_action, 'assign')
  assert.equal(calls[2].payload.p_action, 'remove')
})
test('staffing rejects malformed, cross-origin and unpermitted writes', async () => {
  const { h, route, scenario } = setup()
  for (const body of [null, {}, { action: 'replace', instructor_id: personId, revision: 0 }, { action: 'assign', instructor_id: personId, revision: -1 }]) {
    assert.equal((await route.POST(request(body))).status, 400)
  }
  const crossOrigin = request({ action: 'assign', instructor_id: personId, revision: 0 })
  crossOrigin.headers.set('origin', 'https://other.invalid')
  assert.equal((await route.POST(crossOrigin)).status, 403)
  assert.equal(h.getQueries().filter(query => query.operation === 'rpc').length, 0)
  h.setScenario({ ...scenario, fixtures: { ...scenario.fixtures, roles: [{ id: 'owner', tenant_id: HEAD, key: 'reader' }] } })
  assert.equal((await route.POST(request({ action: 'assign', instructor_id: personId, revision: 0 }))).status, 403)
})
test('staffing returns stale and availability failures without claiming a save', async () => {
  const { h, route, scenario } = setup()
  for (const [code, status] of [['P0003', 409], ['P0004', 422], ['P0001', 422], ['42501', 403]]) {
    h.setScenario({ ...scenario, rpcResults: {}, rpcErrors: { manage_operational_event_staffing: { code, message: 'Outside staff availability' } } })
    assert.equal((await route.POST(request({ action: 'assign', instructor_id: personId, revision: 0 }))).status, status)
  }
})

test('Calendar keeps unstaffed bookings and all assigned instructor identities', async () => {
  const { h, scenario } = setup()
  const row = { event_id: eventId, name: 'Camp', event_type: 'Camp', location_id: 'school', room_id: 'room',
    date: '2027-01-02', starts_at: '10:00', duration_minutes: 60, minimum_staff: 2, instructor_ids: [], instructor_names: [] }
  const route = h.load('app/api/academy/operational-calendar/route.ts')
  const read = () => route.GET(new Request(`http://synthetic.invalid/api/academy/operational-calendar?tenant=${HEAD}`))
  h.setScenario({ ...scenario, rpcResults: { read_operational_event_calendar: [row] } })
  let response = await read()
  assert.equal(response.status, 200)
  let calendar = await response.json()
  assert.equal(calendar.occurrences.length, 1)
  assert.equal(calendar.occurrences[0].teacherName, 'Staffing: 0 of 2 assigned')
  assert.equal(calendar.occurrences[0].eventId, eventId)
  h.setScenario({ ...scenario, rpcResults: { read_operational_event_calendar: [{ ...row,
    instructor_ids: [personId, eventId], instructor_names: ['First Instructor', 'Second Instructor'] }] } })
  response = await read()
  calendar = await response.json()
  assert.deepEqual(calendar.occurrences[0].teacherIds, [personId, eventId])
  assert.equal(calendar.occurrences[0].teacherName, 'First Instructor, Second Instructor')
})
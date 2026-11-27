/* eslint-disable @typescript-eslint/no-require-imports -- Offline onboarding projection and tenant-boundary contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const file = 'app/api/academy/operational-settings/route.ts'
const state = () => ({ snapshot: { data: { students: [], accounts: [], lessons: [] } }, setup: {
  school: [{ id: 'school', values: { timezone: 'America/Los_Angeles', private: 'secret' } }],
  locations: [{ id: 'location', values: { name: 'Synthetic school' }, rooms: [{ id: 'room', name: 'Synthetic room', capacity: '6', serviceIds: ['band'] }] }],
  teachers: [{ id: 'teacher', values: { name: 'Synthetic teacher', availability: JSON.stringify([{ id: 'block', day: 0, from: 840, to: 1080 }]), private: 'secret' } }],
} })
function scenario() { return { env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true' }, authUser: { id: 'auth' }, fixtures: {
  tenants: [{ id: HEAD }], tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'role', status: 'active' }], roles: [{ id: 'role', tenant_id: HEAD, key: 'owner' }],
  academy_workspaces: [{ tenant_id: HEAD, revision: 4, state: state() }],
} } }
function project(value = state()) { return createHarness().load('lib/operational-school-settings.ts').operationalSchoolSettings(value, 4) }
const request = suffix => new Request(`https://synthetic.invalid/api/academy/operational-settings?tenant=${HEAD}${suffix || ''}`)
test('main-app projection reads saved onboarding capacity and explicit availability without granting booking readiness', () => {
  const result = project()
  assert.equal(result.timezone, 'America/Los_Angeles')
  assert.equal(result.rooms[0].capacity, 6)
  assert.equal(result.teachers[0].availability[0].from, 840)
  assert.equal(result.teachers[0].identity_verified, false)
  assert.equal(result.booking_ready, false)
  assert.equal(JSON.stringify(result).includes('secret'), false)
})
test('missing settings and invalid capacities never receive sample or permissive defaults', () => {
  assert.equal(project(null).configured, false)
  assert.equal(project(null).timezone, null)
  assert.equal(project(null).rooms.length, 0)
  for (const capacity of ['', '0', '-1', '1.5', ' 6', '6people', '9007199254740992', 6, null]) {
    const s = state(); s.setup.locations[0].rooms[0].capacity = capacity
    assert.equal(project(s).rooms[0].capacity, null)
    assert.ok(project(s).issues.some(i => i.code === 'room_capacity_not_configured'))
  }
})

test('timezone belongs to school onboarding, with no Pacific or device fallback', () => {
  const { initialOperationalSetup } = createHarness().load('lib/operational-onboarding.ts')
  assert.equal(initialOperationalSetup().school[0].values.timezone, '')
  for (const timezone of ['America/Los_Angeles', 'America/New_York', 'Europe/London', 'Asia/Tokyo']) {
    const s = state(); s.setup.school[0].values.timezone = timezone
    assert.equal(project(s).timezone, timezone)
  }
  for (const timezone of ['', undefined, 'Invalid/Timezone']) {
    const s = state(); s.setup.school[0].values.timezone = timezone
    assert.equal(project(s).timezone, null)
    assert.ok(project(s).issues.some(issue => issue.code === 'timezone_not_configured'))
  }
})
test('availability must be explicit, valid and non-overlapping; legacy working-day defaults are not authority', () => {
  for (const availability of [undefined, 'invalid', '{}', '[{"day":0,"from":900,"to":800}]', '[{"day":0,"from":800,"to":900},{"day":0,"from":850,"to":950}]']) {
    const s = state(); Object.assign(s.setup.teachers[0].values, { availability, days: 'Monday', from: '09:00', to: '21:00' })
    assert.equal(project(s).teachers[0].availability, null)
  }
  const s = state(); s.setup.teachers[0].values.availability = '[]'
  assert.equal(project(s).teachers[0].availability.length, 0, 'Explicitly no hours remains unavailable')
})
test('time off and effective weeks are projected without private notes and invalid exceptions fail closed', () => {
  const s = state(), v = s.setup.teachers[0].values
  v.availabilityWeeks = JSON.stringify([{ week: '2026-11-23', blocks: [{ day: 1, from: 840, to: 1080 }] }])
  v.availabilityOverrides = JSON.stringify([{ date: '2026-11-26', blocks: [] }])
  v.timeOff = JSON.stringify([{ id: 'off', name: 'private leave reason', start: '2026-11-27', end: '2026-11-28', allDay: true }])
  assert.equal(project(s).teachers[0].availability_weeks.length, 1)
  assert.equal(project(s).teachers[0].time_off.length, 1)
  assert.equal(JSON.stringify(project(s)).includes('private leave reason'), false)
  v.timeOff = 'invalid'
  assert.equal(project(s).teachers[0].availability, null)
  assert.equal(project(s).teachers[0].time_off.length, 0)
})
test('sample workspaces, duplicate room identity and invalid school revisions are rejected', () => {
  const s = state(); s.snapshot.data.demoSchool = true
  assert.throws(() => project(s))
  const duplicate = state(); duplicate.setup.locations[0].rooms.push(duplicate.setup.locations[0].rooms[0])
  assert.throws(() => project(duplicate))
  assert.throws(() => createHarness().load('lib/operational-school-settings.ts').operationalSchoolSettings(state(), -1))
})
test('settings API is tenant scoped, no-store, read-only and exposes changes at the saved revision', async () => {
  const h = createHarness(), s = scenario(); h.setScenario(s); const route = h.load(file)
  const first = await route.GET(request()); assert.equal(first.status, 200)
  assert.equal((await first.json()).settings.rooms[0].capacity, 6)
  assert.match(first.headers.get('cache-control'), /private, no-store/)
  const q = h.getQueries().find(q => q.table === 'academy_workspaces')
  assert.ok(q.filters.some(f => f[1] === 'tenant_id' && f[2] === HEAD))
  s.fixtures.academy_workspaces[0].state.setup.locations[0].rooms[0].capacity = '8'
  s.fixtures.academy_workspaces[0].revision = 5; h.setScenario(s)
  const updated = (await (await route.GET(request())).json()).settings
  assert.equal(updated.revision, 5); assert.equal(updated.rooms[0].capacity, 8)
  assert.equal(h.getWrites().length, 0)
})
test('settings API denies anonymous, foreign, demo, unauthorized and default-off requests before domain reads', async () => {
  const noPermission = scenario(); noPermission.fixtures.roles[0].key = 'staff'
  const disabled = scenario(); disabled.env = {}
  for (const [s, req, status] of [[{}, request(), 401], [scenario(), new Request(`https://synthetic.invalid/api/academy/operational-settings?tenant=${DEMO}`), 403], [{ actor: { access: { kind: 'demo', tenantId: DEMO } } }, request(), 403], [noPermission, request(), 403], [disabled, request(), 404]]) {
    const h = createHarness(); h.setScenario(s)
    assert.equal((await h.load(file).GET(req)).status, status)
    assert.equal(h.getQueries().some(q => q.table === 'academy_workspaces'), false)
  }
})
test('settings API rejects unknown parameters, invalid stored state and database failures without fallback', async () => {
  const h = createHarness(), s = scenario(); h.setScenario(s); const route = h.load(file)
  assert.equal((await route.GET(request('&sample=true'))).status, 400)
  assert.equal((await route.GET(request(`&tenant=${HEAD}`))).status, 400)
  s.fixtures.academy_workspaces[0].state.snapshot.data.demoSchool = true; h.setScenario(s)
  assert.equal((await route.GET(request())).status, 503)
  const unavailable = scenario(); unavailable.queryResult = ({ table }) => table === 'academy_workspaces' ? { data: null, error: { message: 'private failure' } } : undefined
  h.setScenario(unavailable)
  const response = await route.GET(request()); assert.equal(response.status, 503)
  assert.equal((await response.text()).includes('private failure'), false)
})
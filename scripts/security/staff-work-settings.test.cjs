/* eslint-disable @typescript-eslint/no-require-imports -- Offline tenant-boundary tests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const person = '10000000-0000-0000-0000-000000000001'
const sibling = '10000000-0000-0000-0000-000000000002'
const file = 'app/api/staff/work-settings/route.ts'
const url = `https://synthetic.invalid/api/staff/work-settings?tenant=${HEAD}&person=${person}`
const setup = { school: [{ id: 'school', values: { timezone: 'America/Los_Angeles' } }], services: [{ id: 'piano', values: { name: 'Piano' } }], locations: [{ id: 'room', values: { name: 'Studio' } }], teachers: [{ id: person, values: { name: 'Same Name', privateField: 'preserve', availability: '[]' } }, { id: sibling, values: { name: 'Same Name', availability: '[]' } }], policies: [] }
function scenario() { return { env: { ENABLE_CONNECTED_SCHOOL_ONBOARDING: 'true' }, authUser: { id: 'auth' }, fixtures: { tenants: [{ id: HEAD }, { id: DEMO }], tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'role', status: 'active' }], roles: [{ id: 'role', tenant_id: HEAD, key: 'owner' }] }, rpcResult: ({ name, payload }) => ({ data: name === 'operational_onboarding_gateway' ? { revision: 3, setup, instructors: [{ id: person, name: 'Same Name' }, { id: sibling, name: 'Same Name' }] } : { revision: payload.p_revision + 1 }, error: null }) } }
const request = (body, selected = url, headers = {}) => new Request(selected, { method: 'PUT', headers, body: JSON.stringify(body) })
test('Staff reads exact stable identity and saves only work fields through the owner gateway', async () => {
  const h = createHarness(); h.setScenario(scenario()); const route = h.load(file)
  const response = await route.GET(new Request(url)); assert.equal(response.status, 200)
  const result = await response.json(); assert.equal(result.record.id, person); assert.equal(result.setup.teachers, undefined)
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  const values = { serviceIds: '["piano"]', assignments: '[{"serviceId":"piano","maxLevel":2}]', availability: '[{"day":0,"from":600,"to":660}]' }
  assert.equal((await route.PUT(request({ revision: 3, values }))).status, 200)
  const write = h.getQueries().find(q => q.table === 'save_staff_work_settings')
  assert.deepEqual(JSON.parse(JSON.stringify(write.payload)), { p_tenant: HEAD, p_actor: 'member', p_auth_source: 'supabase', p_person: person, p_revision: 3, p_values: values })
})
test('nonowners, disabled features, foreign accounts/origins, duplicate targets and identity tampering never write', async () => {
  for (const mode of ['staff', 'disabled', 'foreignTenant', 'foreignOrigin', 'crossSite', 'duplicate', 'unknown', 'identity', 'setup', 'revision', 'nonString', 'invalidService', 'overlap']) {
    const s = scenario(); if (mode === 'staff') s.fixtures.roles[0].key = 'staff'; if (mode === 'disabled') s.env = {}
    const h = createHarness(); h.setScenario(s)
    const body = { revision: mode === 'revision' ? 2 : 3, values: mode === 'identity' ? { name: 'Hijack' } : mode === 'nonString' ? { availability: [] } : mode === 'invalidService' ? { serviceIds: '["foreign"]' } : mode === 'overlap' ? { availability: '[{"day":0,"from":600,"to":700},{"day":0,"from":650,"to":750}]' } : {} }
    if (mode === 'setup') body.setup = setup
    const selected = mode === 'foreignTenant' ? url.replace(HEAD, DEMO) : mode === 'duplicate' ? `${url}&person=${sibling}` : mode === 'unknown' ? url.replace(person, '20000000-0000-0000-0000-000000000001') : url
    const headers = mode === 'foreignOrigin' ? { Origin: 'https://foreign.invalid' } : mode === 'crossSite' ? { 'Sec-Fetch-Site': 'cross-site' } : {}
    assert.ok((await h.load(file).PUT(request(body, selected, headers))).status >= 400, mode)
    assert.equal(h.getQueries().some(q => q.table === 'save_staff_work_settings'), false, mode)
  }
})
test('Admin eligibility saves for the exact person without granting teaching qualifications or permissions', async () => {
  for (const canPerformAdmin of ['yes', 'no']) {
    const h = createHarness(); h.setScenario(scenario())
    const values = { canPerformAdmin }
    const response = await h.load(file).PUT(request({ revision: 3, values }))
    assert.equal(response.status, 200)
    const write = h.getQueries().find(q => q.table === 'save_staff_work_settings')
    assert.equal(write.payload.p_person, person)
    assert.deepEqual(JSON.parse(JSON.stringify(write.payload.p_values)), values)
    assert.equal(h.getWrites().some(write => ['roles', 'role_permissions', 'tenant_memberships'].includes(write.table)), false)
  }
})
test('malformed eligibility and permission-like fields never reach the Staff save gateway', async () => {
  for (const values of [{ canPerformAdmin: '' }, { canPerformAdmin: 'true' }, { canPerformAdmin: true }, { canPerformAdmin: 'YES' }, { canPerformAdmin: null }, { canCoverFrontDesk: 'yes' }, { role: 'owner' }]) {
    const h = createHarness(); h.setScenario(scenario())
    assert.ok((await h.load(file).PUT(request({ revision: 3, values }))).status >= 400)
    assert.equal(h.getQueries().some(q => q.table === 'save_staff_work_settings'), false)
  }
})
test('storage errors, unconfirmed saves and write races never claim success or leak database errors', async () => {
  for (const output of [{ data: { conflict: true }, error: null }, { data: {}, error: null }, { data: null, error: { code: 'P0001', message: 'raw secret' } }]) {
    const s = scenario(), original = s.rpcResult
    s.rpcResult = args => args.name === 'save_staff_work_settings' ? output : original(args)
    const h = createHarness(); h.setScenario(s)
    const response = await h.load(file).PUT(request({ revision: 3, values: {} }))
    assert.ok(response.status >= 400); assert.doesNotMatch(JSON.stringify(await response.json()), /raw secret/)
  }
})
test('missing or duplicate instructor identities fail closed', async () => {
  for (const instructors of [null, [{ id: person, name: 'Same Name' }, { id: person, name: 'Same Name' }]]) {
    const s = scenario(); s.rpcResult = () => ({ data: { revision: 3, setup, instructors }, error: null })
    const h = createHarness(); h.setScenario(s)
    assert.equal((await h.load(file).GET(new Request(url))).status, 503)
  }
})
test('missing saved settings and missing school timezone block rather than seed defaults', async () => {
  for (const configured of [null, { ...setup, school: [{ id: 'school', values: {} }] }]) {
    const s = scenario()
    s.rpcResult = () => ({ data: { revision: 0, setup: configured, instructors: [{ id: person, name: 'Same Name' }] }, error: null })
    const h = createHarness(); h.setScenario(s)
    const response = await h.load(file).GET(new Request(url))
    assert.equal(response.status, 422)
    assert.equal(h.getQueries().some(q => q.table === 'save_staff_work_settings'), false)
  }
})
test('an unlinked legacy teacher is not replaced with an empty native profile by matching its name', async () => {
  const s = scenario()
  s.rpcResult = () => ({ data: { revision: 3, setup: { ...setup, teachers: [{ id: 'legacy-teacher', values: { name: 'Same Name', availability: '[{"day":0,"from":600,"to":720}]' } }] }, instructors: [{ id: person, name: 'Same Name' }] }, error: null })
  const h = createHarness(); h.setScenario(s)
  const response = await h.load(file).GET(new Request(url))
  assert.equal(response.status, 409)
  assert.match((await response.json()).error, /identities must be reconciled/)
  assert.equal(h.getQueries().some(q => q.table === 'save_staff_work_settings'), false)
})
test('a new work record uses its exact native identity when no unlinked records exist', async () => {
  const s = scenario()
  s.rpcResult = () => ({ data: { revision: 3, setup: { ...setup, teachers: [] }, instructors: [{ id: person, name: 'Same Name' }] }, error: null })
  const h = createHarness(); h.setScenario(s)
  const response = await h.load(file).GET(new Request(url))
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.record.id, person)
  assert.equal(result.record.values.availability, '[]')
})
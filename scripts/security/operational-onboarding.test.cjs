/* eslint-disable @typescript-eslint/no-require-imports -- Offline tenant-boundary regression checks. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const file = 'app/api/academy/operational-onboarding/route.ts'
const url = `https://synthetic.invalid/api/academy/operational-onboarding?tenant=${HEAD}`
function scenario() { return { env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true' }, authUser: { id: 'auth' }, fixtures: {
  tenants: [{ id: HEAD }], tenant_memberships: [{ id: 'member', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'role', status: 'active' }], roles: [{ id: 'role', tenant_id: HEAD, key: 'owner' }],
}, rpcResult: ({ payload }) => ({ data: payload.p_action === 'read' ? { revision: 0, setup: null, instructors: [], series: [], bindings: [] } : { revision: payload.p_revision + 1 }, error: null }) } }
const put = (body, headers = {}) => new Request(url, { method: 'PUT', headers, body: JSON.stringify(body) })
test('invalid explicit catalogue settings never reach the persistence gateway', async () => {
  const h = createHarness(); h.setScenario(scenario())
  const response = await h.load(file).PUT(put({ revision: 0, setup: { school: [{ id: 'school', values: { catalogueSettings: '{"version":999}' } }] } }))
  assert.equal(response.status, 422)
  assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
})
test('live onboarding uses an owner-bound gateway, not a sample store', async () => {
  const h = createHarness(); h.setScenario(scenario())
  const route = h.load(file)
  assert.equal((await route.GET(new Request(url))).status, 200)
  assert.equal((await route.PUT(put({ revision: 0, setup: {} }))).status, 200)
  for (const q of h.getQueries().filter(q => q.operation === 'rpc')) {
    assert.equal(q.table, 'operational_onboarding_gateway'); assert.equal(q.payload.p_tenant, HEAD); assert.equal(q.payload.p_actor, 'member'); assert.equal(q.payload.p_auth_source, 'supabase')
  }
})

test('connected onboarding can save settings while calendar corrections and enrollment stay disabled', async () => {
  const s = scenario(); s.env = { ENABLE_CONNECTED_SCHOOL_ONBOARDING: 'true', ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'false', ENABLE_NATIVE_ENROLLMENT: 'false' }
  const h = createHarness(); h.setScenario(s)
  const route = h.load(file)
  assert.equal((await route.GET(new Request(url))).status, 200)
  assert.equal((await route.PUT(put({ revision: 0, setup: {} }))).status, 200)
  assert.ok(h.getQueries().filter(q => q.operation === 'rpc').every(q => q.table === 'operational_onboarding_gateway'))
  const { readFileSync } = require('node:fs'), { resolve } = require('node:path')
  const host = readFileSync(resolve(__dirname, '../../components/calendar/ConnectedSchoolOnboarding.tsx'), 'utf8')
  assert.match(host, /<SchoolSetup live embedded configuredData=/)
  assert.doesNotMatch(host, /loadLocalAcademyWorkspace|saveLocalAcademyWorkspace|createDemoSetup|createDemoWorkspace/)
  assert.match(host, /editorDirty \|\| !loaded/)
})
test('nonowners, disabled features, foreign origins, malformed payloads and duplicate targets never write', async () => {
  for (const mutation of ['staff','disabled','foreign','invalid','duplicate']) {
    const s = scenario(); if (mutation === 'staff') s.fixtures.roles[0].key = 'staff'; if (mutation === 'disabled') s.env = {}
    const h = createHarness(); h.setScenario(s); const route = h.load(file)
    const request = mutation === 'duplicate' ? new Request(`${url}&tenant=${HEAD}`, { method: 'PUT', body: '{}' }) : put(mutation === 'invalid' ? { revision: -1, setup: {} } : { revision: 0, setup: {} }, mutation === 'foreign' ? { Origin: 'https://foreign.invalid' } : {})
    assert.ok((await route.PUT(request)).status >= 400)
    assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
  }
})
test('onboarding conflicts and database denials are not reported as saved', async () => {
  for (const result of [{ data: { conflict: true }, error: null }, { data: null, error: { code: 'P0001', message: 'secret raw database message' } }, { data: {}, error: null }]) {
    const s = scenario(); s.rpcResult = () => result
    const h = createHarness(); h.setScenario(s)
    const response = await h.load(file).PUT(put({ revision: 0, setup: {} }))
    assert.ok(response.status >= 400); assert.equal(JSON.stringify(await response.json()).includes('secret raw'), false)
  }
})

test('main onboarding retains independent school levels, service formats and durations', () => {
  const read = path => readFileSync(resolve(__dirname, '../..', path), 'utf8')
  const source = read('components/calendar/OperationalOnboarding.tsx')
  assert.match(source, /import ServiceEditor from/)
  assert.match(source, /School lesson levels/)
  assert.match(source, /<ServiceEditor values=/)
  assert.match(source, /curriculum=\{service.curriculum/)
  assert.match(source, /plans=\{setup.plans/)
  assert.doesNotMatch(source, /formats: '\["private"\]'/)
  assert.match(read('components/enrollment/StaffEnrollment.tsx'), /: native \? \[\] : \[30, 60\]/)
})
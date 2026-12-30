/* eslint-disable @typescript-eslint/no-require-imports -- Offline route fixtures. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
function fixture({ enabled = true, login = 'login', status = 'active', error } = {}) {
  const h = createHarness()
  h.setScenario({ authUser: login ? { id: login } : null, env: { ENABLE_PARENT_PORTAL: String(enabled) },
    fixtures: { tenant_memberships: [{ id: 'member', tenant_id: HEAD, person_id: 'holder', auth_user_id: 'login', role_id: 'r', status }],
      roles: [{ id: 'r', tenant_id: HEAD, key: 'member' }] },
    rpcResult: () => error ? { error: { code: error, message: 'private details' } } :
      { data: { holderName: 'Parent', students: [], lessons: [] } } })
  const route = h.load('app/api/academy/parent-portal/route.ts')
  return { get: (query = 'tenant='+HEAD, headers = {}) => route.GET(new Request('https://school.invalid/api/academy/parent-portal?'+query, { headers })),
    calls: () => h.getQueries().filter(q => q.operation === 'rpc') }
}
test('parent portal accepts only the signed-in family and school', async () => {
  const { get, calls } = fixture()
  for (const extra of ['account', 'student', 'member', 'tenant', 'login']) {
    assert.equal((await get('tenant='+HEAD+'&'+extra+'='+HEAD)).status, 400)
  }
  assert.equal((await get(undefined, { origin: 'https://other.invalid' })).status, 403)
  assert.notEqual((await get('tenant='+DEMO)).status, 200)
  assert.equal(calls().length, 0)
  const result = await get()
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('cache-control'), 'private, no-store')
  assert.equal(calls()[0].table, 'parent_portal_schedule')
  assert.deepEqual({ ...calls()[0].payload }, { p_tenant: HEAD, p_member: 'member', p_login: 'login' })
})
test('disabled, anonymous and suspended portal requests cannot query a family', async () => {
  for (const options of [{ enabled: false }, { login: null }, { status: 'suspended' }]) {
    const { get, calls } = fixture(options)
    assert.notEqual((await get()).status, 200)
    assert.equal(calls().length, 0)
  }
})
test('portal refuses revoked links and hides database details', async () => {
  for (const [error, status] of [['42501', 403], ['P0001', 503]]) {
    const res = await fixture({error}).get()
    assert.equal(res.status, status)
    assert.doesNotMatch(await res.text(), /private details/)
  }
})

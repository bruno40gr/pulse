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

test('parent access requires a personal administrator and cannot redirect an invitation', async () => {
  for (const role of ['member', 'admin', 'owner']) {
    const h = createHarness()
    h.setScenario({ authUser: { id: 'login' }, env: { ENABLE_PARENT_PORTAL: 'true', ENABLE_PARENT_ACCESS: 'true' },
      fixtures: { tenant_memberships: [{ id: 'member', tenant_id: HEAD, person_id: 'staff', auth_user_id: 'login', role_id: 'r', status: 'active' }],
        roles: [{ id: 'r', tenant_id: HEAD, key: role }] }, rpcResult: () => ({ data: 'grant' }) })
    const route = h.load('app/api/academy/parent-portal/access/route.ts')
    const origin = 'https://school.invalid'
    const send = (extra, source = origin) => route.POST(new Request(origin+'/api/academy/parent-portal/access?tenant='+HEAD, {
      method:'POST', headers: { origin: source, 'content-type':'application/json' },
      body: JSON.stringify({ account: HEAD, holder: DEMO, expected: 'parent@example.invalid', action: 'approve', ...extra }),
    }))
    assert.equal((await send({}, 'https://other.invalid')).status, 403)
    assert.equal((await send({ email: 'substitute@example.invalid' })).ok, false)
    assert.equal((await send({ action: 'invite' })).ok, false)
    assert.equal((await send({ expected: undefined })).ok, false)
    assert.equal((await send({ action: 'revoke' })).ok, false)
    assert.equal((await send({})).status, role === 'member' ? 403 : 200)
    assert.equal((await send({ action: 'revoke', expected: HEAD })).status, role === 'member' ? 403 : 200)
    const rpc = h.getQueries().filter(q => q.operation === 'rpc')
    assert.equal(rpc.length, role === 'member' ? 0 : 2)
    if (rpc.length) assert.deepEqual({ ...rpc[0].payload }, {
      p_tenant: HEAD, p_member: 'member', p_login: 'login', p_account: HEAD, p_holder: DEMO, p_action: 'approve', p_expected: 'parent@example.invalid',
    })
  }
})

test('family claim and read use the personal session without staff privileges', async () => {
  const h = createHarness()
  const env = { ENABLE_PARENT_PORTAL:'true', ENABLE_PARENT_ACCESS:'true' }
  h.setScenario({ env, authUser: { id: 'family' }, fixtures: { tenant_memberships: [], membership_login_links: [] },
    rpcResult: ({name}) => ({ data: name === 'claim_parent_portal' ? 'grant' : { students: [], lessons: [] } }) })
  const origin = 'https://school.invalid'
  const url = origin+'/api/academy/parent-portal'
  const claim = h.load('app/api/academy/parent-portal/claim/route.ts')
  const post = (source, body) => claim.POST(new Request(url+'/claim?tenant='+HEAD, { method:'POST', headers:{ origin:source }, body }))
  assert.equal((await post('https://other.invalid')).status,403)
  assert.equal((await post(origin, JSON.stringify({login:'other'}))).status,400)
  assert.equal((await post(origin)).status,200)
  const get = h.load('app/api/academy/parent-portal/route.ts').GET
  const result = await get(new Request(url+'?tenant='+HEAD))
  assert.equal(result.status,200)
  assert.equal((await result.json()).familyOnly,true)
  const queries = h.getQueries().filter(q=>q.operation==='rpc')
  assert.deepEqual(queries.map(q=>q.table),['claim_parent_portal','parent_login_schedule'])
  for(const q of queries) assert.deepEqual({...q.payload},{ p_tenant:HEAD, p_login:'family' })
})

test('family middleware grants no access to staff or booking endpoints', async () => {
  const h = createHarness()
  h.setScenario({ env:{ENABLE_PARENT_PORTAL:'true',ENABLE_PARENT_ACCESS:'true'}, authUser:{ id:'family' },
    fixtures:{tenant_memberships:[],membership_login_links:[]} })
  const middleware = h.load('middleware.ts').middleware
  async function check(path,method='GET') {
    const url = new URL('https://school.invalid'+path+'?tenant='+HEAD)
    const req = new Request(url,{method})
    req.nextUrl=url
    req.cookies={ get:()=>undefined,getAll:()=>[],set(){} }
    return (await middleware(req)).status
  }
  assert.equal(await check('/parent-portal'),200)
  assert.equal(await check('/api/academy/parent-portal'),200)
  assert.equal(await check('/api/academy/parent-portal/claim','POST'),200)
  for (const path of ['/api/academy/parent-portal/access','/api/account/access','/api/academy/operational-calendar/makeups','/api/contacts']) {
    assert.equal(await check(path,'POST'),401)
  }
})

test('Contacts scopes portal status to one family and personal administrators, with an independent failure state', async () => {
  for (const mode of ['enabled', 'disabled', 'assistant', 'unavailable', 'unscoped']) {
    const h = createHarness()
    h.setScenario({ authUser: { id: 'login' }, env: { ENABLE_PARENT_PORTAL: 'true', ENABLE_PARENT_ACCESS: String(mode !== 'disabled') },
      fixtures: { tenant_memberships: [{ id: 'member', tenant_id: HEAD, person_id: 'staff', auth_user_id: 'login', role_id: 'r', status: 'active' }],
        roles: [{ id: 'r', tenant_id: HEAD, key: mode === 'assistant' ? 'assistant' : 'admin' }],
        permissions: [{ id: 'p', key: 'contacts.manage' }], role_permissions: [{ role_id: 'r', permission_id: 'p' }] },
      rpcResult: () => mode === 'unavailable' ? { error: { code: '42883' } } : { data: [{ holder: 'parent' }] } })
    const route = h.load('app/api/contacts/family/route.ts')
    const res = await route.GET(new Request('https://school.invalid/api/contacts/family?tenant='+HEAD+(mode === 'unscoped' ? '' : '&account='+DEMO)))
    assert.equal(res.status, 200, mode)
    const body = await res.json()
    assert.deepEqual(body.portalAccess, mode === 'enabled' ? [{ holder: 'parent' }] : mode === 'unavailable' ? null : undefined, mode)
    const calls = h.getQueries().filter(q => q.table === 'parent_portal_access_status')
    assert.equal(calls.length, ['enabled', 'unavailable'].includes(mode) ? 1 : 0)
    if (calls.length) assert.deepEqual({ ...calls[0].payload }, { p_member: 'member', p_login: 'login', p_tenant: HEAD, p_account: DEMO })
  }
})

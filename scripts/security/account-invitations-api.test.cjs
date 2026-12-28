/* eslint-disable @typescript-eslint/no-require-imports -- Offline invitation API contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const academy = 'app/api/academy/invitations/route.ts'
const acceptFile = 'app/api/register/accept/route.ts'
const params = { params: Promise.resolve({}) }
const endpoint = `http://synthetic.invalid/api/academy/invitations?tenant=${HEAD}`
const acceptUrl = 'http://synthetic.invalid/api/register/accept'
const sha = value => createHash('sha256').update(value).digest('hex')
const post = (url, body, headers = {}) => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
function scenario() {
  return { env: { ENABLE_NATIVE_ENROLLMENT: 'true', FAMILY_TERMS_TENANT: HEAD, FAMILY_TERMS_RESEND_KEY: 'test',
    FAMILY_TERMS_FROM: 'school@example.test', FAMILY_TERMS_ORIGIN: 'https://school.invalid' }, authUser: { id: 'auth' }, fixtures: {
    tenants: [{ id: HEAD }], tenant_memberships: [{ id: id(2), tenant_id: HEAD, person_id: id(5), auth_user_id: 'auth', role_id: id(3), status: 'active' }], roles: [{ id: id(3), tenant_id: HEAD, key: 'owner' }], role_permissions: [], permissions: [],
    terms_versions: [{ tenant_id: HEAD, version: 'v1', published_at: '2026-11-26T00:00:00.000Z' }],
  }, rpcResult: ({ name, payload }) => {
    if (name === 'publish_terms_version') return { data: { version: payload.p_version, sha256: 'a'.repeat(64) }, error: null }
    if (name === 'create_family_terms_invitation') return { data: { id: payload.p_id, expires_at: '2026-12-03T00:00:00.000Z', terms_version: payload.p_terms_version }, error: null }
    return null
  } }
}
const harness = (s = scenario()) => { const h = createHarness(); h.setScenario(s); return h }
const inviteBody = () => ({ action: 'invite', account_id: id(20), person_id: id(10), email: 'holder@example.test', terms_version: 'v1' })

const middlewareFile = 'middleware.ts'
function anonymousMiddleware(pathname, method = 'GET') {
  const h = createHarness()
  const url = new URL(`http://synthetic.invalid${pathname}`)
  const request = new Request(url, { method })
  request.nextUrl = url
  request.cookies = { get: () => undefined, getAll: () => [], set: () => {} }
  return { h, response: () => h.load(middlewareFile).middleware(request) }
}

test('the account-holder registration page and acceptance API are public', async () => {
  for (const [pathname, method] of [['/register/accept', 'GET'], ['/api/register/accept', 'GET'], ['/api/register/accept', 'POST']]) {
    const { h, response } = anonymousMiddleware(pathname, method)
    assert.equal((await response()).status, 200)
    assert.equal(h.getWrites().length, 0)
  }
  const { response: dashboard } = anonymousMiddleware('/dashboard')
  assert.equal((await dashboard()).status, 307)
})

test('invitations require an enabled native school owner in the same tenant', async () => {
  const admin = scenario(); admin.fixtures.roles[0].key = 'admin'
  const suspended = scenario(); suspended.fixtures.tenant_memberships[0].status = 'suspended'
  const disabled = scenario(); disabled.env.ENABLE_NATIVE_ENROLLMENT = 'false'
  for (const [s, target, status] of [[{}, post(endpoint, inviteBody()), 401], [{ actor: { access: { kind: 'demo', tenantId: DEMO } } }, post(endpoint, inviteBody()), 403], [admin, post(endpoint, inviteBody()), 403], [suspended, post(endpoint, inviteBody()), 403], [disabled, post(endpoint, inviteBody()), 404], [scenario(), post(endpoint.replace(HEAD, DEMO), inviteBody()), 403]]) {
    const h = harness(s), response = await h.load(academy).POST(target, params)
    assert.equal(response.status, status)
    assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
    assert.match(response.headers.get('cache-control'), /no-store/)
  }
})

test('invitation bodies are strictly parsed and reject cross-site writes', async () => {
  for (const [request, status] of [
    [post(endpoint, inviteBody(), { origin: 'https://foreign.invalid' }), 403],
    [post(endpoint, inviteBody(), { 'sec-fetch-site': 'cross-site' }), 403],
    [post(`${endpoint}&account_id=${id(20)}`, inviteBody()), 400],
    [post(endpoint, { action: 'invite' }), 400],
    [post(endpoint, { ...inviteBody(), account_id: 'account' }), 400],
    [post(endpoint, { ...inviteBody(), person_id: id(10).replace('0000-0000-0000-000000000010', 'nope') }), 400],
    [post(endpoint, { ...inviteBody(), email: 'not-an-email' }), 400],
    [post(endpoint, { ...inviteBody(), terms_version: 'bad version!' }), 400],
    [post(endpoint, { ...inviteBody(), hours: 0 }), 400],
    [post(endpoint, { ...inviteBody(), hours: 721 }), 400],
    [post(endpoint, { ...inviteBody(), staff_note: 'x' }), 400],
    [post(endpoint, { action: 'publish_terms', version: 'v2', body: 'short' }), 400],
    [post(endpoint, { action: 'publish_terms', version: 'v2', body: 'x'.repeat(200001) }), 400],
    [post(endpoint, { action: 'publish_terms', version: 'v2', body: 'x'.repeat(220000) }), 413],
    [post(endpoint, { action: 'revoke' }), 400],
  ]) {
    const h = harness(), response = await h.load(academy).POST(request, params)
    assert.equal(response.status, status)
    assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
  }
})

test('terms publish once, and only a hash of the invitation token reaches storage', async () => {
  const config = scenario()
  let message
  config.syntheticFetch = async (url, opts) => {
    assert.equal(url, 'https://api.resend.com/emails')
    message = JSON.parse(opts.body)
    return Response.json({ id: id(41) })
  }
  config.queryResult = q => q.operation === 'update' ? { data: { id: q.filters.find(f => f[1] === 'id')[2] } } : null
  const h = harness(config), route = h.load(academy)
  const published = await route.POST(post(endpoint, { action: 'publish_terms', version: 'v2', body: 'Synthetic terms body long enough to publish.' }), params)
  assert.equal(published.status, 200)
  const created = await route.POST(post(endpoint, inviteBody()), params)
  assert.equal(created.status, 200)
  const body = await created.json()
  assert.equal(body.submitted,true)
  assert.deepEqual(message.to,['holder@example.test'])
  const token = message.text.match(/https:\/\/school.invalid\/register\/accept#token=([a-f0-9]{64})$/)[1]
  assert.ok(!JSON.stringify(body).includes(token))
  assert.equal(body.accept_path,undefined)
  const rpcs = h.getQueries().filter(q => q.operation === 'rpc')
  assert.deepEqual(rpcs.map(q => q.table), ['publish_terms_version', 'create_family_terms_invitation'])
  assert.equal(rpcs[0].payload.p_body, 'Synthetic terms body long enough to publish.')
  const invite = rpcs[1].payload
  assert.equal(invite.p_account, id(20))
  assert.equal(invite.p_person, id(10))
  assert.equal(invite.p_terms_version, 'v1')
  assert.equal(invite.p_hours, 168)
  assert.equal(invite.p_token_hash, sha(token), 'Storage receives the hash of the emitted token')
  assert.ok(!JSON.stringify(h.getQueries()).includes(token), 'The raw token never reaches storage')
  assert.equal(h.getQueries().find(q => q.operation === 'update').payload.delivery_id,id(41))
})

test('invitation failures never fabricate a link', async () => {
  for (const [code, status] of [['P0001', 409], ['XX000', 503]]) {
    const s = scenario()
    s.rpcResult = () => ({ data: null, error: { code, message: 'private detail' } })
    const h = harness(s), response = await h.load(academy).POST(post(endpoint, inviteBody()), params)
    assert.equal(response.status, status)
    const text = await response.text()
    assert.equal(JSON.parse(text).accept_path, undefined)
    assert.ok(!text.includes('private detail'))
  }
})

test('acceptance is public but only through a valid one-time token', async () => {
  const token = 'a'.repeat(64)
  const read = async (query, data) => {
    const s = scenario(); s.rpcResult = ({ payload }) => payload.p_token_hash ? { data, error: null } : null
    const h = harness(s), response = await h.load(acceptFile).GET(new Request(`${acceptUrl}${query}`), params)
    return { h, response }
  }
  assert.equal((await read('', null)).response.status, 400)
  assert.equal((await read('?token=short', null)).response.status, 400)
  assert.equal((await read(`?token=${token}&x=1`, null)).response.status, 400)
  const invite = { person_name: 'Fictional Holder', account_name: 'Fictional Family', email: 'holder@example.test', expires_at: '2026-12-03T00:00:00.000Z', terms_version: 'v1', terms_body: 'Synthetic terms body.', terms_sha256: 'b'.repeat(64) }
  const ok = await read(`?token=${token}`, invite)
  assert.equal(ok.response.status, 200)
  assert.equal((await ok.response.json()).terms_version, 'v1')
  const rpc = ok.h.getQueries().find(q => q.operation === 'rpc')
  assert.equal(rpc.payload.p_token_hash, sha(token), 'Lookup uses the hash, never the token')
  const disabled = scenario(); disabled.env.ENABLE_NATIVE_ENROLLMENT = 'false'
  assert.equal((await harness(disabled).load(acceptFile).GET(new Request(`${acceptUrl}?token=${token}`), params)).status, 404)
})

test('acceptance records the version and maps refusals without leaking detail', async () => {
  const token = 'c'.repeat(64)
  const accept = async (s, body = { token }, headers = { 'user-agent': 'Synthetic Browser/1.0' }) => { const h = harness(s); return { h, response: await h.load(acceptFile).POST(post(acceptUrl, body, headers), params) } }
  assert.equal((await accept(scenario(), { token: 'nope' })).response.status, 400)
  assert.equal((await accept(scenario(), { token, extra: 1 })).response.status, 400)
  assert.equal((await accept(scenario(), { token }, { origin: 'https://foreign.invalid' })).response.status, 403)
  for (const [message, status] of [['Invitation expired', 410], ['Invitation was withdrawn', 410], ['Invitation already accepted', 409], ['Invitation is not valid', 404], ['private database detail', 404]]) {
    const s = scenario(); s.rpcResult = () => ({ data: null, error: { code: 'P0001', message } })
    const { response } = await accept(s)
    assert.equal(response.status, status)
    assert.ok(!(await response.text()).includes('private database detail'))
  }
  const s = scenario()
  s.rpcResult = ({ payload }) => payload.p_user_agent ? { data: { tenant_id: HEAD, account_id: id(20), person_id: id(10), terms_version: 'v1', accepted_at: '2026-11-26T12:00:00.000Z', enrollments_updated: 2 }, error: null } : null
  const { h, response } = await accept(s)
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.terms_version, 'v1')
  assert.equal(body.enrollments_updated, 2)
  const rpc = h.getQueries().find(q => q.operation === 'rpc')
  assert.equal(rpc.payload.p_token_hash, sha(token))
  assert.equal(rpc.payload.p_user_agent, 'Synthetic Browser/1.0')
  const unconfirmed = scenario(); unconfirmed.rpcResult = () => ({ data: { accepted_at: null }, error: null })
  assert.equal((await accept(unconfirmed)).response.status, 503)
})

test('Onboarding shows historical subscription evidence only to the signed-in school owner', async () => {
  const route = 'app/api/academy/opus-terms/route.ts'
  const url = endpoint.replace('invitations','opus-terms')
  const admin = scenario()
  admin.fixtures.roles[0].key = 'admin'
  for (const [s, target] of [[{},url],[admin,url],[scenario(),url.replace(HEAD,DEMO)],[scenario(),url+'&tenant='+HEAD]]) {
    const h = harness(s)
    assert.ok([400,401,403].includes((await h.load(route).GET(new Request(target))).status))
    assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
  }
  const rows = [{ accepted: true, source_version: 'June' }, { accepted: false, source_version: null }]
  const h = harness({ ...scenario(), rpcResult: ({ name, payload }) => {
    assert.equal(name, 'school_opus_terms')
    assert.deepEqual({ ...payload }, { p_tenant: HEAD, p_actor: id(2), p_auth_source: 'supabase' })
    return { data: rows, error: null }
  } })
  const result = await h.load(route).GET(new Request(url))
  assert.equal(result.status,200)
  assert.deepEqual(await result.json(), { records: rows })
})


test('family email is opt-in and delivery is distinct from acceptance', async () => {
  const s = scenario()
  delete s.env.FAMILY_TERMS_RESEND_KEY
  const h = harness(s)
  assert.equal((await h.load(academy).POST(post(endpoint,inviteBody()))).status,503)
  assert.equal(h.getWrites().length,0)
  const failed = scenario()
  failed.syntheticFetch = async () => Response.json({ error: 'private' },{ status: 500 })
  const f = harness(failed)
  assert.equal((await f.load(academy).POST(post(endpoint,inviteBody()))).status,503)
  assert.equal(f.getQueries().find(q => q.operation === 'update').payload.delivery_failed,true)
  const delivered = scenario()
  delivered.fixtures.account_invitations = [{tenant_id: HEAD,id:id(4),delivery_id:id(41)}]
  delivered.syntheticFetch = async () => Response.json({id:id(41),last_event:'delivered',text:'private'})
  const result = await harness(delivered).load(academy).POST(post(endpoint,{action:'delivery',id:id(4)}))
  assert.deepEqual(await result.json(),{status:'Delivered'})
})

test('published history requires owner access and a bounded page', async () => {
  const s = scenario()
  const body = {action:'review',version:'v1',page:0}
  s.rpcResult = ({name,payload}) => {
    assert.equal(name,'family_terms_review')
    assert.equal(payload.p_tenant,HEAD)
    return {data:{version:'v1',body:'Original wording',rows:[]}}
  }
  const route = harness(s).load(academy)
  assert.equal((await (await route.POST(post(endpoint,body))).json()).body,'Original wording')
  assert.equal((await route.POST(post(endpoint,{...body,page:-1}))).status,400)
  s.fixtures.roles[0].key = 'admin'
  assert.equal((await harness(s).load(academy).POST(post(endpoint,body))).status,403)
})

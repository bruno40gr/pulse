/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic route verification. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const origin = 'https://school.invalid'
const base = origin + '/api/academy/parent-portal'
const email = 'parent@example.invalid'
const send = { action: 'send', email }
const verify = { action: 'verify', email, code: '012345' }
const env = { ENABLE_PARENT_PORTAL: 'true', ENABLE_PARENT_ACCESS: 'true', ENABLE_PARENT_EMAIL_CODES: 'true' }
function setup({ method = 'otp', allowed = true, enabled = true, revoked = false } = {}) {
  const h = createHarness()
  const calls = []
  h.setScenario({
    env: { ...env, ENABLE_PARENT_EMAIL_CODES: String(enabled), ENABLE_PRIVATE_MAKEUPS: 'true', ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true' },
    serverClient: (_url, key, { cookies, cookieOptions }) => {
      assert.equal(key, 'synthetic-only')
      assert.equal(cookieOptions.name, 'odeon-parent')
      assert.ok(cookies.getAll().every(c => c.name.startsWith('odeon-parent')))
      const user = { id: 'verified', email }
      return { auth: {
        async signInWithOtp(opts) { calls.push(opts); return { error: null } },
        async verifyOtp(opts) {
          calls.push(opts)
          if (opts.token !== verify.code) return { data: {}, error: {} }
          cookies.setAll([{ name: 'odeon-parent', value: 'fictional', options: {} }])
          return { data: { user, session: {} }, error: null }
        },
        async getClaims() { return { data: { claims: { sub:user.id, email, amr:[{ method }] } } } },
        async getUser() { return { data: { user } } },
        async signOut(opts) { calls.push(opts); return { error: null } },
      } }
    },
    rpcResult: ({ name, payload }) => {
      if (name === 'parent_email_attempt') return { data: allowed }
      if (revoked) return { error: { code: '42501' } }
      if (name === 'save_parent_contact') return { data: true }
      if (name === 'save_parent_child') return { data: true }
      if (name === 'change_parent_lesson') return { data: { action: payload.p_action, times: [] } }
      if (name === 'save_parent_note') return { data: { id: 'note', audience: 'family' } }
      return { data: name === 'claim_parent_portal' ? 'grant' : { students: [], lessons: [] } }
    },
  })
  const endpoint = h.load('app/api/academy/parent-portal/email/route.ts')
  const post = (body, source = origin) => endpoint.POST(new Request(base+'/email?tenant='+HEAD, {
    method: 'POST', headers: { origin: source, 'content-type': 'application/json', cookie:'staff=untouched; odeon-parent=old' },
    body: JSON.stringify(body),
  }))
  const get = () => h.load('app/api/academy/parent-portal/route.ts').GET(new Request(base+'?tenant='+HEAD,
    { headers: { cookie:'staff=untouched; odeon-parent=fictional' } }))
  return { h, calls, post, get, rpc: () => h.getQueries().filter(q => q.operation === 'rpc') }
}

test('email sign-in sends only for a direct holder and never reveals eligibility in the response', async () => {
  const blocked = setup({ allowed:false })
  const active = setup()
  const first = await blocked.post(send)
  const second = await active.post({ ...send, email: ' Parent@Example.invalid ' })
  assert.equal(first.status,202)
  assert.equal(second.status,202)
  assert.equal(await first.text(),await second.text())
  assert.equal((await blocked.post(verify)).status,403)
  assert.equal(blocked.calls.length,0)
  assert.equal(active.calls[0].email,email)
  assert.equal(active.calls[0].options.shouldCreateUser,true)
  assert.equal(active.rpc()[0].payload.p_tenant,HEAD)
  assert.equal(active.rpc()[0].payload.p_send,true)
})

test('invalid, cross-origin and disabled requests never call the provider', async () => {
  const { calls, post, rpc } = setup()
  assert.equal((await setup({enabled:false}).post(send)).status,404)
  assert.equal((await post(send,'https://another.invalid')).status,403)
  for (const body of [{...verify,code:'bad'}, {...send,holder:HEAD}, {...verify,login:'other'}, {...send,email:'invalid'}])
    assert.equal((await post(body)).status,400)
  assert.equal(calls.length+rpc().length,0)
})

test('only a successful OTP and current grant publish a family cookie', async () => {
  for (const revoked of [true,false]) {
    const { calls, post, rpc, get } = setup({revoked})
    const wrong = await post({...verify,code:'222222'})
    assert.equal(wrong.status,403)
    assert.equal(wrong.headers.has('set-cookie'),false)
    const result = await post(verify)
    assert.equal(calls[1].type,'email')
    assert.equal(result.status, revoked ? 403 : 200)
    assert.equal(result.headers.has('set-cookie'),!revoked)
    assert.equal(rpc().at(-1).payload.p_login,'verified')
    assert.equal(JSON.stringify(rpc()).includes(verify.code),false)
    if (!revoked) assert.match(result.headers.get('set-cookie'), /odeon-parent=fictional; Path=\/api\/academy\/parent-portal; HttpOnly/)
    const schedule = await get()
    assert.equal(schedule.status,revoked ? 403 : 200)
    if (!revoked) assert.equal((await schedule.json()).emailSession,true)
    assert.equal(rpc().at(-1).table,'parent_login_schedule')
    const logout = await post({action:'logout'})
    assert.match(logout.headers.get('set-cookie'), /odeon-parent=; .*Max-Age=0/)
    assert.doesNotMatch(logout.headers.get('set-cookie'), /staff/)
  }
})

test('email mode only opens the login shell and exact code handler to signed-out visitors', async () => {
  const h = createHarness()
  h.setScenario({ env })
  const middleware = h.load('middleware.ts').middleware
  async function check(path,method='GET',cookies=[]) {
    const url = new URL(origin+path+'?tenant='+HEAD)
    const req = new Request(url,{method})
    req.nextUrl=url
    req.cookies={get:()=>undefined,getAll:()=>cookies,set(){}}
    return (await middleware(req)).status
  }
  assert.equal(await check('/parent-portal'),200)
  assert.equal(await check('/api/academy/parent-portal/email','POST'),200)
  assert.equal(await check('/api/academy/parent-portal/email'),401)
  assert.equal(await check('/api/academy/parent-portal'),401)
  assert.equal(await check('/api/academy/parent-portal','GET',[{name:'odeon-parent.0',value:'chunk'}]),200)
  assert.equal(await check('/api/academy/parent-portal/access','POST'),401)
  assert.equal(await check('/api/academy/parent-portal/claim','POST'),401)
})

test('installed Supabase SSR round trips a family session without sending or accepting staff cookies', async () => {
  const { createServerClient } = require('@supabase/ssr')
  const h = createHarness()
  const user = { id: 'family-user', email, aud: 'authenticated', app_metadata: {}, user_metadata: {} }
  const paths = []
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = [encode({alg:'HS256'}),encode({sub:user.id,email,amr:[{method:'otp'}],exp:Math.floor(Date.now()/1000)+3600}),encode('fictional')].join('.')
  const localFetch = async (input, init) => {
    const path = new URL(input).pathname
    paths.push(path)
    if (path === '/auth/v1/otp') return Response.json({})
    if (path === '/auth/v1/verify') {
      assert.equal(JSON.parse(init.body).token, verify.code)
      return Response.json({ user, access_token:token, refresh_token:'fixture', expires_in:3600, token_type:'bearer' })
    }
    if (path === '/auth/v1/user') {
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer '+token)
      return Response.json(user)
    }
    throw Error('Unexpected Auth operation')
  }
  h.setScenario({ env, serverClient: (url,key,opts) =>
    createServerClient(url,key,{ ...opts, global:{ fetch:localFetch } }),
    rpcResult: ({name}) => ({ data: name === 'parent_email_attempt' ? true :
      name === 'claim_parent_portal' ? 'grant' : { students:[], lessons:[] } }) })
  const endpoint = h.load('app/api/academy/parent-portal/email/route.ts')
  const post = body => endpoint.POST(new Request(base+'/email?tenant='+HEAD, {
    method:'POST', headers:{origin,'content-type':'application/json',cookie:'staff=isolated'},body:JSON.stringify(body),
  }))
  assert.equal((await post(send)).status,202)
  const verified = await post(verify)
  assert.equal(verified.status,200)
  const cookie = verified.headers.get('set-cookie')
  assert.match(cookie, /^odeon-parent=.+; Path=\/api\/academy\/parent-portal; HttpOnly/)
  const get = h.load('app/api/academy/parent-portal/route.ts').GET
  const schedule = await get(new Request(base+'?tenant='+HEAD, { headers:{cookie:'staff=isolated; '+cookie.split(';')[0]} }))
  assert.equal(schedule.status,200)
  assert.deepEqual(paths,['/auth/v1/otp','/auth/v1/verify','/auth/v1/user','/auth/v1/user'])
  assert.equal(h.getQueries().at(-1).payload.p_login,user.id)
})

test('portal makeup requests use the verified family cookie with no caller-selected scope or staff identity', async () => {
  const { h, rpc } = setup()
  const route = h.load('app/api/academy/operational-calendar/makeups/route.ts')
  const post = (extra, cookie = 'odeon-parent=fictional') => route.POST(new Request(base+'/makeups?tenant='+HEAD, {
    method: 'POST', headers: { origin, cookie, 'content-type':'application/json' },
    body: JSON.stringify({ view:'self', action:'list', ...extra }),
  }))
  assert.equal((await post({}, 'staff=staff')).status,403)
  assert.equal((await post({view:'staff'})).status,403)
  assert.equal((await post({account:HEAD})).status,400)
  assert.equal(rpc().length,0)
  assert.equal((await post({})).status,200)
  assert.equal(rpc()[0].payload.p_login,'verified')
  assert.equal(rpc()[0].payload.p_source,'parent')
  assert.equal(rpc()[0].payload.p_member,null)
  assert.equal(rpc()[0].payload.p_self,true)
})

test('a shared note accepts only the verified session and student, with no caller-selected author or audience', async () => {
  const { h, rpc } = setup()
  const endpoint = h.load('app/api/academy/parent-portal/notes/route.ts')
  const post = (extra, cookie='odeon-parent=fixture') => endpoint.POST(new Request(base+'/notes?tenant='+HEAD, {
    method:'POST',headers:{origin,cookie,'content-type':'application/json'},
    body:JSON.stringify({student:HEAD,text:'Piano lesson',links:[],...extra}),
  }))
  assert.equal((await post({},'staff=test')).status,403)
  assert.equal((await post({actor:'staff'})).status,400)
  assert.equal((await post({audience:'internal'})).status,400)
  assert.equal((await post({links:[{url:'javascript:test'}]})).status,400)
  assert.equal(rpc().length,0)
  assert.equal((await post({})).status,200)
  assert.equal(rpc()[0].payload.p_login,'verified')
  assert.equal(rpc()[0].payload.p_student,HEAD)
})

test('holder edits cannot select another person, change the login or use a staff cookie', async () => {
  const { h, rpc } = setup()
  const route = h.load('app/api/academy/parent-portal/contact/route.ts')
  const before = { firstName: 'Sam', lastName: 'Smith', phone: '', birthday: '' }
  const contact = { ...before, phone: '555-0100' }
  const post = (extra, cookie='odeon-parent=fixture') => route.POST(new Request(base+'/contact?tenant='+HEAD, {
    method:'POST',headers:{origin,cookie,'content-type':'application/json'},
    body:JSON.stringify({before,contact,...extra}),
  }))
  assert.equal((await post({},'staff=test')).status,403)
  assert.equal((await post({account:HEAD})).status,400)
  assert.equal((await post({contact:{...contact,email:'other@example.invalid'}})).status,400)
  assert.equal(rpc().length,0)
  assert.equal((await post({})).status,200)
  assert.equal(rpc()[0].payload.p_login,'verified')
  assert.equal(rpc()[0].payload.p_contact.phone,'555-0100')
})

test('regular lesson changes use the verified family identity and a reviewed occurrence only', async () => {
  const { h, rpc } = setup()
  const route = h.load('app/api/academy/parent-portal/lessons/route.ts')
  const post = (extra, cookie='odeon-parent=fixture', source=origin) => route.POST(new Request(base+'/lessons?tenant='+HEAD, {
    method:'POST',headers:{origin:source,cookie,'content-type':'application/json'},
    body:JSON.stringify({action:'cancel',lesson:HEAD,version:'b'.repeat(64),...extra}),
  }))
  assert.equal((await post({},'staff=test')).status,403)
  assert.equal((await post({},'odeon-parent=fixture','https://another.invalid')).status,403)
  for (const extra of [{account:HEAD},{grant:true},{action:'move'},{action:'move',start:'2028-02-31T12:00'},
    {start:'2028-02-20T13:00'},{version:''},{action:'series'}]) assert.equal((await post(extra)).status,400)
  assert.equal(rpc().length,0)
  assert.equal((await post({})).status,200)
  // Only the gateway can submit a move with its destination-bound review.
  assert.equal((await post({action:'move',start:'2028-02-20T13:00'})).status,400)
  assert.equal(rpc().length,1)
  assert.equal((await post({action:'times',start:'2028-02-20T13:00'})).status,200)
  assert.equal(rpc()[1].payload.p_action,'times')
  assert.equal(rpc()[0].payload.p_login,'verified')
  assert.equal(rpc()[0].payload.p_start,null)
  assert.equal(rpc()[1].payload.p_start,'2028-02-20T13:00')
})

test('adding and editing a child never accepts a chosen account, adult role or existing person link', async () => {
  const { h, rpc } = setup()
  const endpoint = h.load('app/api/academy/parent-portal/dependents/route.ts')
  const contact = { firstName: 'Alex', lastName: 'Smith', phone: '', birthday: '2020-02-02', email: '' }
  const post = (body, cookie='odeon-parent=fixture') => endpoint.POST(new Request(base+'/dependents?tenant='+HEAD, {
    method:'POST',headers:{origin,cookie,'content-type':'application/json'}, body:JSON.stringify({contact,...body}),
  }))
  assert.equal((await post({operation:HEAD},'staff=test')).status,403)
  for (const extra of [{account:HEAD},{role:'parent'},{student:HEAD},{personId:HEAD},{contact:{...contact,email:'bad'}}])
    assert.equal((await post({operation:HEAD,...extra})).status,400)
  assert.equal(rpc().length,0)
  assert.equal((await post({operation:HEAD})).status,200)
  assert.equal((await post({student:HEAD,before:contact})).status,200)
  assert.equal(rpc()[0].payload.p_login,'verified')
  assert.equal(rpc()[0].payload.p_student,null)
  assert.equal(rpc()[1].payload.p_operation,null)
})

test('auto-confirmed password sessions cannot claim or read family records in email-code mode', async () => {
  const { h, get, rpc } = setup({ method: 'password' })
  assert.equal((await get()).status,401)
  const claim = h.load('app/api/academy/parent-portal/claim/route.ts')
  assert.equal((await claim.POST(new Request(base+'/claim?tenant='+HEAD, { method:'POST', headers:{origin} }))).status,404)
  assert.equal(rpc().length,0)
})

test('billing uses the verified login and only accepts structured requests', async () => {
  const { h, rpc } = setup()
  const post = (body, cookie='odeon-parent=test', source=origin, ctx=h) =>
    ctx.load('app/api/academy/parent-portal/billing/route.ts').POST(new Request(base+'/billing?tenant='+HEAD, {
      method:'POST',headers:{origin:source,cookie,'content-type':'application/json'},body:JSON.stringify(body),
    }))
  const request = {action:'invoice',student:HEAD,id:HEAD,from:'2028-02-01',to:'2028-02-29',purpose:'Reimbursement'}
  assert.equal((await post(request,'staff=only')).status,403)
  assert.equal((await post(request,undefined,'https://other.invalid')).status,403)
  for (const extra of [{payer:HEAD},{account:HEAD},{card:'test'},{to:'2028-02-30'},{purpose:'custom'},{action:'charge'}])
    assert.equal((await post({...request,...extra})).status,400)
  assert.equal(rpc().length,0)
  for (const body of [request,{action:'read'},{action:'payer',id:HEAD,student:HEAD,plan:HEAD,payer:HEAD},
    ...['withdraw','accept','decline'].map(action=>({action,id:HEAD}))]) {
    assert.equal((await post(body)).status,200)
    assert.equal(rpc().at(-1).payload.p_login,'verified')
  }
  assert.equal((await post(request,undefined,origin,setup({revoked:true}).h)).status,403)
})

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

test('signed-in records keep family notes, current lessons and only the server supplied balance', () => {
  const h = createHarness()
  h.setScenario({})
  const { portalRecords } = h.load('lib/academy/parent-portal-records.ts')
  const family = {
    accountId: HEAD, holder: { id: 'parent', firstName: 'Sam' }, holderName: 'Sam', today: '2028-04-01',
    students: [{ id: 'a', firstName: 'Lee', notes: [{ audience: 'family', text: 'shared' }, { audience: 'internal', text: 'hidden' }] }],
    lessons: ['a','foreign'].map(studentId => ({ studentId, id: 'one', enrollmentId: 'one', date: '2028-04-04', time: '12:30', duration: 45 })),
    subscriptions: [{studentId:'a',id:'without-lesson',rate:5000},{studentId:'foreign',id:'other'}],
    credits: [{studentId:'a'}, {studentId:'foreign'}], billingComplete: false,
    invoices: [{id:'invoice', accountId: HEAD, total: 5000, paid: 2000}],
  }
  const result = portalRecords(family)
  assert.equal(result.data.students[0].notes.length, 1)
  assert.equal(result.data.students[0].notes[0].text, 'shared')
  assert.equal(result.credits.length, 1)
  assert.equal(result.lessons.length, 1)
  assert.equal(result.children[0].programs[0].duration, 45)
  assert.deepEqual(result.children[0].subscriptions.map(item => item.id), ['without-lesson'])
  assert.equal(result.billingComplete, false)
  assert.equal(result.data.invoices[0].paidMinor, 2000)
  assert.equal(result.data.invoices[0].status, 'Open')
  const detail = portalRecords({ ...family, invoices: [{ ...family.invoices[0], recipient: 'Sam Lee', credit: 1000,
    lines: [{description:'Tuition', quantity:2, rate:2500}, {description:'Books', quantity:1, rate:1000}] }] }).data.invoices[0]
  assert.equal(detail.payerName, 'Sam Lee')
  assert.equal(detail.lines.length, 3)
  assert.equal(detail.lines.reduce((sum,row) => sum + row.quantity * row.unitMinor,0),5000)
  assert.throws(() => portalRecords({ ...family, invoices: undefined }))
})

test('the product owns all six portal tabs and Beta provides the simulation adapter', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const read = name => fs.readFileSync(path.join(__dirname, '../..', name), 'utf8')
  const product = 'components/parent-portal'
  const main = read('app/parent-portal/FamilySchedule.tsx')
  const beta = read('components/academy/content-studio-prototype/students/ParentPortal.tsx')
  for (const caller of [main, beta]) assert.match(caller, /from '@\/components\/parent-portal\/ParentPortal'/)
  assert.match(beta, /preview=\{\{/)
  assert.match(main, /live=\{\{/)
  for (const dir of [product,'app/parent-portal']) {
    for (const name of fs.readdirSync(path.join(__dirname,'../..',dir))) {
      if (/\.tsx?$/.test(name)) assert.doesNotMatch(read(dir+'/'+name), /content-studio-prototype|odeon-demo|createDemoWorkspace/)
    }
  }
  const portal = read(product+'/ParentPortal.tsx')
  assert.deepEqual(Array.from(portal.matchAll(/key: '[^']+', label: '([^']+)'/g), match => match[1]),
    ['Home','Lessons','Makeups','Notes','Billing'])
  assert.doesNotMatch(read('components/contacts/LiveFamilyManagement.tsx'), /Approve portal access|Revoke portal access/)
})

test('attendance scope comes from the authorized schedule, not the caller', async () => {
  const h = createHarness()
  const student = '11111111-1111-4111-8111-111111111111'
  h.setScenario({ authUser: { id: 'login' }, env: { ENABLE_PARENT_PORTAL: 'true' },
    fixtures: { tenant_memberships: [{ id: 'member', tenant_id: HEAD, person_id: 'holder', auth_user_id: 'login', role_id: 'r', status: 'active' }],
      roles: [{ id: 'r', tenant_id: HEAD, key: 'member' }] },
    rpcResult: ({name}) => name === 'parent_attendance_for_students'
      ? { data: [{ id: 'lesson', studentId: student, status: 'Present' }] }
      : { data: { students: [{ id: student }], lessons: [] } } })
  const get = h.load('app/api/academy/parent-portal/route.ts').GET
  const response = await get(new Request('https://school.invalid/api/academy/parent-portal?tenant='+HEAD))
  assert.equal(response.status,200)
  assert.equal((await response.json()).lessonHistory[0].status,'Present')
  const reads = h.getQueries().filter(q => q.operation === 'rpc')
  assert.deepEqual(reads.map(q => q.table), ['parent_portal_schedule', 'parent_attendance_for_students'])
  assert.equal(reads[1].payload.p_tenant,HEAD)
  assert.deepEqual(Array.from(reads[1].payload.p_students),[student])
})

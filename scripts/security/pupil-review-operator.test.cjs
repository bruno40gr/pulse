/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic network-free owner route checks. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness: newHarness, HEAD } = require('./synthetic-harness.cjs')
const createHarness = input => { const h = newHarness(); h.setScenario(input || {}); return h }
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
const file = 'app/api/academy/calendar-corrections/pupil-review/route.ts'
const url = `http://synthetic.invalid/api/academy/calendar-corrections/pupil-review?tenant=${HEAD}`
const action = () => ({ series_id:id(10), school_revision:9, revision:2, action:'rereview', reason:'Confirm exact saved pupil time' })
const approval = () => ({ version:1, tenant_id:HEAD, enrollment_id:id(8), student_id:id(6), teacher_person_id:id(4), source_subscription_id:'sub', source_client_id:'client', source_staff_id:'staff', service_id:'piano', location_id:'school', room_id:'one', timezone:'America/Los_Angeles', weekday:2, lesson_time:'15:00:00', duration_minutes:30, effective_from:'2026-12-01', through_date:'2026-12-29', revision:3, approved_by_membership_id:id(2), reason:action().reason, revoked:false })
const result = () => ({ approval:approval(), school_revision:9, series_id:id(10), action:'rereview', reason:action().reason, fingerprint:'a'.repeat(64) })
function scenario() { return { env:{ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS:'true',OPERATIONAL_CALENDAR_PREVIEW_SECRET:'synthetic-owner-pupil-review-secret-32-bytes'}, authUser:{id:'auth'}, fixtures:{ tenants:[{id:HEAD}], tenant_memberships:[{id:id(2),tenant_id:HEAD,person_id:id(5),auth_user_id:'auth',role_id:id(3),status:'active'}], roles:[{id:id(3),tenant_id:HEAD,key:'owner'}], role_permissions:[], permissions:[] }, rpcResults:{pupil_exception_operator_gateway:result()} } }
const post = body => new Request(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
test('only active owners reach the gateway; flags and secret fail closed', async()=> {
  const admin=scenario(); admin.fixtures.roles[0].key='admin'; admin.fixtures.permissions=[{id:id(9),key:'calendar.correct'}]; admin.fixtures.role_permissions=[{role_id:id(3),permission_id:id(9)}]
  const suspended=scenario(); suspended.fixtures.tenant_memberships[0].status='suspended'
  const disabled=scenario(); disabled.env={}
  const noSecret=scenario(); delete noSecret.env.OPERATIONAL_CALENDAR_PREVIEW_SECRET
  for(const [input,status] of [[{},401],[admin,403],[suspended,403],[disabled,404],[noSecret,503]]) {
    const h=createHarness(input), response=await h.load(file).POST(post({mode:'preview',review:action()}))
    assert.equal(response.status,status); assert.equal(h.getQueries().some(q=>q.operation==='rpc'),false)
  }
})
test('signed preview binds action, reason, revisions and series; apply requires token',async()=>{
  const h=createHarness(scenario()), route=h.load(file)
  const response=await route.POST(post({mode:'preview',review:action()})); assert.equal(response.status,200)
  assert.match(response.headers.get('cache-control'),/no-store/)
  const {preview_token}=await response.json()
  assert.equal((await route.POST(post({mode:'apply',review:action(),preview_token}))).status,200)
  for(const patch of [{reason:'Changed reason'},{school_revision:10},{revision:3},{series_id:id(11)},{action:'revoke'}]) assert.equal((await route.POST(post({mode:'apply',review:{...action(),...patch},preview_token}))).status,409)
  assert.equal((await route.POST(post({mode:'apply',review:action(),preview_token:'broken'}))).status,409)
})
test('strict input forbids identities, raw slots and caller-selected actors',async()=>{
  const h=createHarness(scenario()), route=h.load(file)
  for(const review of [{...action(),slot:{}},{...action(),tenant_id:HEAD},{...action(),actor:id(2)},{...action(),revision:-1},{...action(),reason:' '},{...action(),action:'approve'}]) assert.equal((await route.POST(post({mode:'preview',review}))).status,400)
  assert.equal(h.getQueries().some(q=>q.operation==='rpc'),false)
})
test('history uses service gateway and validates tenant and contract',async()=>{
  const input=scenario(); input.rpcResults.pupil_exception_operator_gateway={series_id:id(10),school_revision:9,approval:approval(),teacher_name:'Saved teacher',room_name:'School / One',history:[{revision:3,recorded_at:'2026-11-26T10:00:00Z',actor_name:'Owner',reason:'Reviewed',revoked:false}]}
  const h=createHarness(input), route=h.load(file)
  assert.equal((await route.GET(new Request(`${url}&series_id=${id(10)}`))).status,200)
  assert.equal((await route.GET(new Request(`${url}&series_id=invalid`))).status,400)
  assert.equal((await route.GET(new Request(`${url}&series_id=${id(10)}&actor=${id(2)}`))).status,400)
  input.rpcResults.pupil_exception_operator_gateway.approval.tenant_id=id(99)
  assert.equal((await createHarness(input).load(file).GET(new Request(`${url}&series_id=${id(10)}`))).status,503)
})
test('stale reviews require reload; unsafe revoke explains refusal; storage errors stay private',async()=>{
  for(const [error,status,pattern] of [[{code:'P0001',message:'Stale exception revision'},409,/Reload/],[{code:'P0001',message:'Outside teacher availability'},422,/not revoked/],[{code:'42501',message:'private table details'},503,/Reload/]]) {
    const input=scenario(); input.rpcErrors={pupil_exception_operator_gateway:error}
    const response=await createHarness(input).load(file).POST(post({mode:'preview',review:{...action(),action:'revoke'}}))
    assert.equal(response.status,status); const body=await response.json(); assert.match(body.error,pattern); assert.doesNotMatch(body.error,/private table/)
  }
})
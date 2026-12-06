/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic owner boundary tests; no hosted writes. */
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHarness,HEAD}=require('./synthetic-harness.cjs')
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
const file='app/api/contacts/[id]/subscription-freeze/route.ts'
const url=`http://synthetic.invalid/api/contacts/${id(5)}/subscription-freeze?tenant=${HEAD}`
const params={params:Promise.resolve({id:id(5)})}
const proposal={enrollment_id:id(8),operation_id:id(20),revision:2,school_revision:9,starts_on:'2027-01-12',returns_on:'2027-02-01',reason:'Temporary break'}
const state={enrollment_id:id(8),revision:2,school_revision:9,timezone:'America/Los_Angeles',today:'2026-11-27',slot_policy:'Hold the slot',fee_policy:'No fee',freezes:[]}
function scenario(){return {env:{ENABLE_OPERATIONAL_SUBSCRIPTION_FREEZE:'true',OPERATIONAL_CALENDAR_PREVIEW_SECRET:'synthetic-freeze-preview-secret-minimum-32'},authUser:{id:'auth'},fixtures:{tenants:[{id:HEAD}],tenant_memberships:[{id:id(2),tenant_id:HEAD,person_id:id(5),auth_user_id:'auth',role_id:id(3),status:'active'}],roles:[{id:id(3),tenant_id:HEAD,key:'owner'}],permissions:[],role_permissions:[],students:[{id:id(6),person_id:id(5),tenant_id:HEAD}],enrollments:[{id:id(8),student_id:id(6),tenant_id:HEAD}]},rpcResults:{subscription_freeze_gateway:{proposal,revision:3,released:2,added:0,fingerprint:'a'.repeat(64),timezone:state.timezone}}}}
function setup(s=scenario()){const h=createHarness();h.setScenario(s);return {h,route:h.load(file)}}
const post=body=>new Request(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
test('freeze strict proposal dates, identities, revisions and unknown fields fail closed',()=>{
  const {h}=setup(),{subscriptionFreezeProposal:parse}=h.load('lib/subscription-freeze.ts')
  assert.ok(parse(proposal))
  for(const p of [{...proposal,returns_on:proposal.starts_on},{...proposal,starts_on:'2027-02-30'},{...proposal,reason:' '},{...proposal,revision:-1},{...proposal,actor:id(2)},{...proposal,returns_on:'2029-01-01'}])assert.equal(parse(p),null)
})
test('only active signed-in owners with flag and secret reach freeze gateway',async()=>{
  const admin=scenario();admin.fixtures.roles[0].key='admin'
  const suspended=scenario();suspended.fixtures.tenant_memberships[0].status='suspended'
  const disabled=scenario();disabled.env.ENABLE_OPERATIONAL_SUBSCRIPTION_FREEZE='false'
  const noSecret=scenario();delete noSecret.env.OPERATIONAL_CALENDAR_PREVIEW_SECRET
  for(const [s,status] of [[{},401],[admin,403],[suspended,403],[disabled,404],[noSecret,503]]){
    const {h,route}=setup(s);assert.equal((await route.POST(post({mode:'preview',proposal}),params)).status,status);assert.equal(h.getQueries().some(q=>q.operation==='rpc'),false)
  }
})
test('preview token binds dates, reason, operation and enrollment; cross-site writes denied',async()=>{
  const {route}=setup()
  const preview=await route.POST(post({mode:'preview',proposal}),params)
  assert.equal(preview.status,200)
  const {preview_token}=await preview.json()
  assert.equal((await route.POST(post({mode:'apply',proposal,preview_token}),params)).status,200)
  for(const patch of [{returns_on:'2027-02-02'},{reason:'Different'},{operation_id:id(21)},{school_revision:10}]) assert.equal((await route.POST(post({mode:'apply',proposal:{...proposal,...patch},preview_token}),params)).status,409)
  const request=post({mode:'preview',proposal});request.headers.set('origin','https://untrusted.invalid')
  assert.equal((await route.POST(request,params)).status,403)
  const crossSite=post({mode:'preview',proposal});crossSite.headers.set('sec-fetch-site','cross-site')
  assert.equal((await route.POST(crossSite,params)).status,403)
  const notJson=post({mode:'preview',proposal});notJson.headers.set('content-type','text/application/json-extra')
  assert.equal((await route.POST(notJson,params)).status,400)
})
test('only exact complete freeze receipts become a usable review or confirmation',async()=>{
  const baseline=scenario().rpcResults.subscription_freeze_gateway
  const {validSubscriptionFreezeResult:valid,validSubscriptionFreezeState:validState}=setup().h.load('lib/subscription-freeze.ts')
  assert.equal(valid(baseline,proposal),true)
  for(const change of [v=>{v.proposal={...proposal,reason:'Changed'}},v=>{v.proposal={...proposal,extra:true}},v=>{v.added=-1},v=>{delete v.added},v=>{v.released=Number.MAX_SAFE_INTEGER+1},v=>{v.timezone='Invalid/Zone'},v=>{v.fingerprint='bad'},v=>{v.revision=2}]) {
    const data=structuredClone(baseline);change(data)
    assert.equal(valid(data,proposal),false)
    const s=scenario();s.rpcResults.subscription_freeze_gateway=data
    assert.equal((await setup(s).route.POST(post({mode:'preview',proposal}),params)).status,503)
  }
  assert.equal(validState({...state,freezes:[{operation_id:id(40),starts_on:'2027-01-01',returns_on:'2029-01-01',reason:'Too long'}]},id(8)),false)
})
test('foreign enrollment never reaches gateway and saved-state guard rejects malformed identity',async()=>{
  const s=scenario();s.fixtures.enrollments[0].student_id=id(99)
  const {h,route}=setup(s)
  assert.equal((await route.POST(post({mode:'preview',proposal}),params)).status,404)
  assert.equal(h.getQueries().some(q=>q.operation==='rpc'),false)
  const good=scenario();good.rpcResults.subscription_freeze_gateway=state
  const reader=setup(good).route
  assert.equal((await reader.GET(new Request(`${url}&enrollment_id=${id(8)}`),params)).status,200)
  good.rpcResults.subscription_freeze_gateway={...state,enrollment_id:id(99)}
  assert.equal((await setup(good).route.GET(new Request(`${url}&enrollment_id=${id(8)}`),params)).status,503)
})
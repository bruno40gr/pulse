/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic network-free API execution. */
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHarness,HEAD,DEMO}=require('./synthetic-harness.cjs')
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
const file='app/api/academy/admin-assignments/route.ts',url=`http://synthetic.invalid/api/academy/admin-assignments?tenant=${HEAD}`
const proposal=()=>({action:'create',id:id(10),settings_revision:3,person_id:id(4),responsibility_id:'closing',location_id:'school',room_id:'',starts_on:'2026-12-01',through_date:'2026-12-15',starts_at:'17:00:00',duration_minutes:30,repeat:'weekly',include_ten_minute_break:true,notes:'',reason:'Schedule closing'})
const assignment=p=>{const {action,settings_revision,reason,...fields}=p;void action;void settings_revision;void reason;return {...fields,tenant_id:HEAD,revision:0,timezone:'America/Los_Angeles',responsibility_name:'Closing',occurrences:[{date:p.starts_on,status:'confirmed'}]}}
const post=(body,headers={})=>new Request(url,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)})
function scenario(){return {env:{ENABLE_OPERATIONAL_ADMIN_ASSIGNMENTS:'true',ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS:'true',OPERATIONAL_CALENDAR_PREVIEW_SECRET:'synthetic-only-preview-secret-32-bytes'},authUser:{id:'auth'},fixtures:{tenants:[{id:HEAD}],tenant_memberships:[{id:id(2),tenant_id:HEAD,person_id:id(5),auth_user_id:'auth',role_id:id(3),status:'active'}],roles:[{id:id(3),tenant_id:HEAD,key:'owner'}],role_permissions:[],permissions:[]}}}
function harness(s=scenario()){
  s.rpcResult=s.rpcResult||(({name,payload})=>name==='operational_admin_gateway'?{data:payload.p_action==='read'?{revision:3,assignments:[],setup:{school:[],teachers:[],locations:[],adminResponsibilities:[]}}:{assignment:assignment(payload.p_proposal.action==='replace'?payload.p_proposal.replacement:payload.p_proposal),settings_revision:payload.p_proposal.settings_revision+(payload.p_proposal.action==='replace'?2:1),fingerprint:'a'.repeat(64)},error:null}:null)
  const h=createHarness();h.setScenario(s);return h
}
test('native Admin read/create uses exact server identity and signed review with private responses',async()=>{
  const h=harness(),route=h.load(file),p=proposal()
  assert.equal((await route.GET(new Request(url))).status,200)
  const preview=await route.POST(post({action:'preview',proposal:p}));assert.equal(preview.status,200)
  const data=await preview.json()
  const applied=await route.POST(post({action:'apply',proposal:p,preview_token:data.preview_token}));assert.equal(applied.status,200)
  assert.match(applied.headers.get('cache-control'),/no-store/)
  const q=h.getQueries().filter(q=>q.operation==='rpc').at(-1)
  assert.equal(q.table,'operational_admin_gateway');assert.equal(q.payload.p_tenant,HEAD);assert.equal(q.payload.p_actor,id(2));assert.equal(q.payload.p_auth_source,'supabase');assert.equal(q.payload.p_fingerprint,'a'.repeat(64))
})
test('Admin anonymous/demo/nonowner/suspended/foreign and disabled access never reaches RPC',async()=>{
  const staff=scenario();staff.fixtures.roles[0].key='staff'
  const suspended=scenario();suspended.fixtures.tenant_memberships[0].status='suspended'
  const disabled=scenario();disabled.env.ENABLE_OPERATIONAL_ADMIN_ASSIGNMENTS='false'
  for(const [s,request] of [[{},new Request(url)],[{actor:{access:{kind:'demo',tenantId:DEMO}}},new Request(url)],[staff,new Request(url)],[suspended,new Request(url)],[disabled,new Request(url)],[scenario(),new Request(url.replace(HEAD,id(99)))],[scenario(),new Request(url+'&tenant='+HEAD)]]){
    const h=harness(s);assert.ok((await h.load(file).GET(request)).status>=400);assert.equal(h.getQueries().some(q=>q.operation==='rpc'),false)
  }
})
test('Admin strict fields, dates, source/actor injection and foreign origins are rejected before storage',async()=>{
  const h=harness(),route=h.load(file),p=proposal()
  for(const patch of [{actor:id(9)},{tenant_id:HEAD},{person_id:'display-name'},{duration_minutes:'30'},{duration_minutes:20},{starts_at:'17:10:00'},{starts_on:'2026-02-30'},{include_ten_minute_break:'yes'},{repeat:'daily'},{room_id:null},{settings_revision:-1},{through_date:'2028-01-01'}])assert.equal((await route.POST(post({action:'preview',proposal:{...p,...patch}}))).status,400)
  assert.equal((await route.POST(post({action:'preview',proposal:p},{origin:'https://foreign.invalid'}))).status,403)
  assert.equal((await route.POST(post({action:'preview',proposal:p},{'content-type':'text/plain'}))).status,415)
  assert.equal(h.getQueries().some(q=>q.operation==='rpc'),false)
})
test('Admin signed approval rejects altered requests, tokens and cross-domain reuse',async()=>{
  const h=harness(),route=h.load(file),p=proposal()
  const {preview_token}=await(await route.POST(post({action:'preview',proposal:p}))).json()
  const count=h.getQueries().filter(q=>q.operation==='rpc').length
  for(const [proposal,token] of [[{...p,reason:'Changed'},preview_token],[p,preview_token+'x'],[p,''],[{...p,settings_revision:4},preview_token]])assert.equal((await route.POST(post({action:'apply',proposal,preview_token:token}))).status,409)
  assert.equal(h.getQueries().filter(q=>q.operation==='rpc').length,count)
})
test('Admin replacement is one signed proposal with bounded occurrence scope and revision',async()=>{
  const h=harness(),route=h.load(file),replacement={...proposal(),id:id(11),settings_revision:4,repeat:'once',through_date:'2026-12-01'}
  const p={action:'replace',id:id(10),settings_revision:3,revision:0,date:'2026-12-01',scope:'occurrence',reason:'Change duty',replacement}
  const response=await route.POST(post({action:'preview',proposal:p}));assert.equal(response.status,200)
  const data=await response.json();assert.equal((await route.POST(post({action:'apply',proposal:p,preview_token:data.preview_token}))).status,200)
  for(const patch of [{replacement:{...replacement,id:p.id}},{replacement:{...replacement,settings_revision:3}},{replacement:{...replacement,repeat:'weekly'}},{date:'2026-02-30'}])assert.equal((await route.POST(post({action:'preview',proposal:{...p,...patch}}))).status,400)
})
test('Admin storage denial and malformed results cannot masquerade as saved or leak SQL',async()=>{
  for(const result of [{data:null,error:{code:'P0001',message:'Stale school settings revision'}},{data:null,error:{code:'P0001',message:'secret SQL conflict'}},{data:{},error:null},{data:{assignment:{...assignment(proposal()),tenant_id:id(99)},settings_revision:4,fingerprint:'a'.repeat(64)},error:null}]){
    const s=scenario();s.rpcResult=()=>result;const h=harness(s),response=await h.load(file).POST(post({action:'preview',proposal:proposal()}))
    assert.ok(response.status>=400);assert.equal(JSON.stringify(await response.json()).includes('secret SQL'),false)
  }
})
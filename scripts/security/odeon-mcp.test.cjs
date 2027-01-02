/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHarness,HEAD,DEMO}=require('./synthetic-harness.cjs')
const base='https://mcp.odeon.example'
const issuer='https://identity.odeon.example'
const user='10000000-0000-0000-0000-000000000001'
const token='opaque-token-for-test-only-01234567890'
const env={ENABLE_ODEON_MCP:'true',ODEON_MCP_ORIGIN:base,ODEON_MCP_ISSUER:issuer,
  ODEON_MCP_INTROSPECTION_URL:issuer+'/introspect',ODEON_MCP_INTROSPECTION_ID:'resource',
  ODEON_MCP_INTROSPECTION_SECRET:'synthetic-only',ODEON_MCP_CLIENTS:JSON.stringify({[HEAD]:'client-a',[DEMO]:'client-b'}),
  NEXT_PUBLIC_SUPABASE_URL:'https://db.example'}
const member=(tenant,status='active')=>({id:'membership-'+tenant,tenant_id:tenant,person_id:'person-'+tenant,auth_user_id:user,status,role_id:'role-'+tenant})
const role=(tenant,key='owner')=>({id:'role-'+tenant,tenant_id:tenant,key,role_permissions:[]})
const claims=(tenant,patch={})=>({active:true,iss:issuer,aud:base+'/api/mcp/'+tenant,sub:user,client_id:tenant===HEAD?'client-a':'client-b',
  iat:Math.floor(Date.now()/1000)-1,exp:Math.floor(Date.now()/1000)+600,scope:'odeon.read',...patch})
const request=tenant=>new Request(base+'/api/mcp/'+tenant,{headers:{Authorization:'Bearer '+token}})
function setup({tenant=HEAD,status='active',claim=claims(tenant),config=env,roleKey='owner'}={}){
  const h=createHarness()
  h.setScenario({env:config,fixtures:{tenant_memberships:[member(tenant,status)],roles:[role(tenant,roleKey)]},
    syntheticFetch:(url,init)=>{
      assert.equal(url,issuer+'/introspect')
      assert.equal(init.redirect,'error')
      assert.equal(init.body.get('token'),token)
      return Response.json(claim)
    }})
  return h
}
test('configured per-academy grant resolves fresh active membership and tenant-scoped role',async()=>{
  const h=setup(), auth=h.load('lib/mcp/auth.ts')
  const result=await auth.authenticate(request(HEAD),auth.configuration(HEAD))
  assert.equal(result.context.tenantId,HEAD)
  assert.equal(result.context.roleKey,'owner')
  assert.ok(h.getQueries().every(q=>q.operation==='select'))
  assert.equal(await auth.authenticate(request(DEMO),auth.configuration(DEMO)),null)
})
test('reject revoked, wrong audience, wrong issuer, cross-client, expired, missing scope and suspended membership',async()=>{
  const patches=[{active:false},{aud:base+'/api/mcp/'+DEMO},{iss:'https://other.example'},{client_id:'client-b'},
    {exp:1},{scope:'openid'},{sub:'not-uuid'},{aud:[base+'/api/mcp/'+HEAD,'https://other.example']}]
  for(const patch of patches){
    const h=setup({claim:claims(HEAD,patch)}), auth=h.load('lib/mcp/auth.ts')
    assert.equal(await auth.authenticate(request(HEAD),auth.configuration(HEAD)),null)
    assert.equal(h.getQueries().length,0)
  }
  const h=setup({status:'suspended'}), auth=h.load('lib/mcp/auth.ts')
  assert.equal(await auth.authenticate(request(HEAD),auth.configuration(HEAD)),null)
})
test('default off, unknown schools, duplicate clients and ordinary Supabase issuer are denied',()=>{
  for(const config of [{...env,ENABLE_ODEON_MCP:'false'},{...env,ODEON_MCP_CLIENTS:JSON.stringify({[HEAD]:'same',[DEMO]:'same'})},
    {...env,ODEON_MCP_ISSUER:'https://db.example/auth/v1',ODEON_MCP_INTROSPECTION_URL:'https://db.example/introspect'}]){
    const h=setup({config})
    assert.equal(h.load('lib/mcp/auth.ts').configuration(HEAD),null)
  }
  assert.equal(setup().load('lib/mcp/auth.ts').configuration('unknown'),null)
})
test('tool discovery and direct invocation enforce same permissions; no arbitrary tenant, SQL or write tools',async()=>{
  const p=setup().load('lib/mcp/protocol.ts')
  const actor={roleKey:'staff',permissions:new Set(['staff.read','contacts.read'])}
  const call=(name,args)=>({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})
  let calls=0
  const run=async()=>{calls++;return {ok:true}}
  const list=await p.dispatch({jsonrpc:'2.0',id:1,method:'tools/list'},actor,run,()=>{})
  assert.equal(list.result.tools.some(t=>t.name==='billing_payments'),false)
  assert.ok(list.result.tools.every(t=>t.annotations.readOnlyHint && !t.annotations.destructiveHint))
  for(const msg of [call('billing_payments',{from:'2027-01-01',to:'2027-01-02'}),call('list_schedule',{from:'2027-01-01',to:'2027-01-02',tenant:DEMO}),
    call('list_schedule',{from:'2027-02-30',to:'2027-03-01'}),call('list_schedule',{from:'2027-01-01',to:'2027-04-01'}),call('execute_sql',{}),call('cancel_lesson',{})]) {
    assert.ok((await p.dispatch(msg,actor,run,()=>{})).error)
  }
  assert.equal(calls,0)
  const valid=await p.dispatch(call('list_schedule',{from:'2027-01-01',to:'2027-01-02'}),actor,run,()=>{})
  assert.equal(valid.result.structuredContent.ok,true)
  assert.equal(calls,1)
})
test('notifications never execute tool handlers; upstream failures return no fabricated data',async()=>{
  const p=setup().load('lib/mcp/protocol.ts'), actor={roleKey:'owner',permissions:new Set()}
  let n=0
  const run=async()=>{n++;throw Error('private database error')}
  const params={name:'school_context',arguments:{}}
  assert.equal(await p.dispatch({jsonrpc:'2.0',method:'tools/call',params},actor,run,()=>{}),null)
  const result=await p.dispatch({jsonrpc:'2.0',id:1,method:'tools/call',params},actor,run,()=>{})
  assert.equal(n,1)
  assert.equal(result.result.isError,true)
  assert.doesNotMatch(JSON.stringify(result),/private database error/)
})
test('private request context cannot be bound to another tenant or a write method',async()=>{
  const h=setup(), auth=h.load('lib/mcp/auth.ts'), ctx=h.load('lib/request-context.ts')
  const result=await auth.authenticate(request(HEAD),auth.configuration(HEAD))
  assert.throws(()=>ctx.bindMcpReadContext(new Request('https://internal.invalid?tenant='+DEMO),result.context))
  assert.throws(()=>ctx.bindMcpReadContext(new Request('https://internal.invalid?tenant='+HEAD,{method:'POST'}),result.context))
  const read=new Request('https://internal.invalid?tenant='+HEAD)
  ctx.bindMcpReadContext(read,result.context)
  assert.equal((await ctx.resolveMembershipRequestContext(read,HEAD)).context.tenantId,HEAD)
  assert.equal((await ctx.resolveMembershipRequestContext(new Request(read),HEAD)).ok,false)
})
test('actual MCP calendar reader isolates two populated academies and counts distinct group students',async()=>{
  const h=createHarness()
  const state={snapshot:{data:{students:[],accounts:[],lessons:[]},makeups:{}},setup:{
    school:[{values:{timezone:'America/Los_Angeles'}}],teachers:[],locations:[],services:[],policies:[],
    calendarPolicy:[{values:{policy:JSON.stringify({commitments_reviewed_from:'2026-12-01',commitments_reviewed_through:'2027-02-01'})}}]}}
  const row=(id,student,extra={})=>({id,wall_start:'2027-01-02T10:00:00',date:'2027-01-02',duration_minutes:30,
    instrument:'Piano',student_person_ids:[student],student_names:[student],status:'confirmed',...extra})
  h.setScenario({env:{...env,ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS:'true',ENABLE_OPERATIONAL_EVENTS:'true'},
    fixtures:{academy_workspaces:[{tenant_id:HEAD,state},{tenant_id:DEMO,state}]},
    rpcResult:({name,payload})=>{
      if(name==='read_school_calendar_occurrences') return {data:payload.p_tenant===HEAD?[row('a','student-a'),row('b','student-a',{student_person_ids:['student-a','student-b'],student_names:['A','B']})]:[row('c','student-c')],error:null}
      if(name==='operational_admin_gateway') return {data:{assignments:[]},error:null}
      if(name==='read_operational_event_calendar') return {data:[],error:null}
      return {data:null,error:null}
    }})
  const {runRead}=h.load('lib/mcp/readers.ts')
  const context=tenant=>({tenantId:tenant,roleKey:'owner',authSource:'supabase',authUserId:user,membershipStatus:'active',membershipId:'m-'+tenant,permissions:new Set()})
  const dates={from:'2027-01-02',to:'2027-01-02'}
  const a=await runRead(context(HEAD),'list_schedule',dates)
  const b=await runRead(context(DEMO),'list_schedule',dates)
  assert.equal(a.summary.distinctScheduledStudents,2)
  assert.equal(b.summary.distinctScheduledStudents,1)
  assert.doesNotMatch(JSON.stringify(a),/student-c/)
  assert.doesNotMatch(JSON.stringify(b),/student-a|student-b/)
  assert.ok(h.getQueries().every(q=>q.operation==='select'||q.operation==='rpc'))
  assert.ok(h.getQueries().filter(q=>q.operation==='rpc').every(q=>[HEAD,DEMO].includes(q.payload.p_tenant)))
  await assert.rejects(runRead(context(HEAD),'list_schedule',{from:'2027-03-02',to:'2027-03-02'}))
})
test('HTTP MCP challenges unauthenticated calls and completes a real route initialize, list, and tool invocation',async()=>{
  const h=createHarness()
  const state={snapshot:{data:{students:[],accounts:[],lessons:[]},makeups:{}},setup:{
    school:[{values:{timezone:'America/Los_Angeles'}}],teachers:[],locations:[],services:[],policies:[],
    calendarPolicy:[{values:{policy:JSON.stringify({commitments_reviewed_from:'2026-12-01',commitments_reviewed_through:'2027-02-01'})}}]}}
  h.setScenario({env,fixtures:{academy_workspaces:[{tenant_id:HEAD,state}],tenant_memberships:[member(HEAD),member(DEMO)],roles:[role(HEAD),role(DEMO)]},
    syntheticFetch:()=>Response.json(claims(HEAD))})
  const route=h.load('app/api/mcp/[tenant]/route.ts')
  const post=(tenant,body,authenticated=true,extra={})=>route.POST(new Request(base+'/api/mcp/'+tenant,{method:'POST',headers:{
    'Content-Type':'application/json',...(authenticated?{Authorization:'Bearer '+token}:{}),...extra},body:JSON.stringify(body)}),{params:Promise.resolve({tenant})})
  const message=(method,params={})=>({jsonrpc:'2.0',id:1,method,params})
  const challenge=await post(HEAD,message('initialize'),false)
  assert.equal(challenge.status,401)
  assert.match(challenge.headers.get('www-authenticate'),/resource_metadata=/)
  assert.equal((await post(DEMO,message('tools/list'))).status,401)
  assert.equal((await post(HEAD,message('tools/list'),true,{Origin:'https://evil.example'})).status,403)
  const init=await (await post(HEAD,message('initialize',{protocolVersion:'2025-06-18'}))).json()
  assert.equal(init.result.protocolVersion,'2025-06-18')
  const discovery=await (await post(HEAD,message('tools/list'))).json()
  assert.equal(discovery.result.tools.length,8)
  const context=await (await post(HEAD,message('tools/call',{name:'school_context',arguments:{}}))).json()
  assert.equal(context.result.structuredContent.timezone,'America/Los_Angeles')
  assert.equal((await post(HEAD,{jsonrpc:'2.0',method:'notifications/initialized'})).status,202)
  assert.equal(h.getWrites().length,0)
})

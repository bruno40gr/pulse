/* eslint-disable @typescript-eslint/no-require-imports -- Offline persistence contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const h = createHarness()
const { academyWorkspaceKey: key, loadLocalAcademyWorkspace, saveLocalAcademyWorkspace } = h.load('lib/academy/academy-workspace-storage.ts')
const state = () => ({ snapshot: { data: {students: [], accounts: [], lessons: []}, makeups: {} }, setup: {teachers: [], locations: [], services: [], policies: []} })
const storage = () => { const map = new Map(); return { getItem: key => map.get(key) ?? null, setItem: (key,value) => map.set(key,value), removeItem: key => map.delete(key) } }
test('session workspace migrates once; durable data survives fresh sessions without stale overwrite', () => {
 const local=storage(), session=storage(); session.setItem(key,JSON.stringify(state()))
 assert.ok(loadLocalAcademyWorkspace(local,session)); assert.equal(session.getItem(key),null)
 const updated=state(); updated.setup.teachers=[{id:'teacher',values:{canPerformAdmin:'yes'}}]
 saveLocalAcademyWorkspace(local,updated); session.setItem(key,JSON.stringify(state()))
 assert.equal(loadLocalAcademyWorkspace(local,session).setup.teachers[0].values.canPerformAdmin,'yes')
 assert.equal(loadLocalAcademyWorkspace(local,storage()).setup.teachers.length,1)
})
test('corrupt and unavailable storage is explicit and not overwritten', () => {
 const local=storage(); local.setItem(key,'invalid')
 assert.throws(()=>loadLocalAcademyWorkspace(local,storage())); assert.equal(local.getItem(key),'invalid')
 assert.throws(()=>saveLocalAcademyWorkspace({setItem(){throw new Error('quota')}},state()),/quota/)
})
test('empty durable or session entries are corrupt, not permission to restore or initialize', () => {
 for (const durable of [true,false]) {
  const local=storage(),session=storage()
  if(durable) {local.setItem(key,'');session.setItem(key,JSON.stringify(state()))}
  else session.setItem(key,'')
  const beforeLocal=local.getItem(key),beforeSession=session.getItem(key)
  const readLocal={getItem:name=>name===key?beforeLocal:null,setItem(){throw Error('Must not overwrite corrupt storage')}}
  const readSession={getItem:name=>name===key?beforeSession:null,removeItem(){throw Error('Must not clear corrupt storage')}}
  assert.throws(()=>loadLocalAcademyWorkspace(readLocal,readSession))
  assert.equal(local.getItem(key),beforeLocal)
  assert.equal(session.getItem(key),beforeSession)
 }
})
test('durable copy loads without accessing denied session storage', () => {
 const local=storage();local.setItem(key,JSON.stringify(state()))
 assert.ok(loadLocalAcademyWorkspace(local,{getItem(){throw Error('Session storage denied')}}))
})
test('successful durable migration survives session cleanup denial; failed write retains recovery source', () => {
 const local=storage(),session=storage(),serialized=JSON.stringify(state())
 session.setItem(key,serialized)
 const deniedCleanup={getItem:session.getItem,removeItem(){throw Error('Session cleanup denied')}}
 assert.ok(loadLocalAcademyWorkspace(local,deniedCleanup))
 assert.equal(local.getItem(key),serialized)
 assert.equal(session.getItem(key),serialized)
 const newer=state();newer.setup.teachers=[{id:'new',values:{name:'New durable choice'}}]
 saveLocalAcademyWorkspace(local,newer)
 assert.equal(loadLocalAcademyWorkspace(local,deniedCleanup).setup.teachers[0].id,'new')
 const unavailable={getItem:()=>null,setItem(){throw Error('Quota')}}
 assert.throws(()=>loadLocalAcademyWorkspace(unavailable,session),/Quota/)
 assert.equal(session.getItem(key),serialized)
})
test('stale local copies cannot replace a newer save or restore an externally deleted copy', () => {
 const local=storage(), first=state()
 const baseline=saveLocalAcademyWorkspace(local,first,null)
 const newer=state(); newer.setup.teachers=[{id:'newer',values:{name:'Newer save'}}]
 const latest=saveLocalAcademyWorkspace(local,newer,baseline)
 const stale=state(); stale.setup.teachers=[{id:'stale',values:{name:'Stale tab'}}]
 assert.throws(()=>saveLocalAcademyWorkspace(local,stale,baseline),/Another staff member/)
 assert.equal(local.getItem(key),latest)
 local.removeItem(key)
 assert.throws(()=>saveLocalAcademyWorkspace(local,stale,latest),/Another staff member/)
 assert.equal(local.getItem(key),null)
})
test('matching copy, identical concurrent state and recovered quota permit a safe retry', () => {
 const local=storage(), draft=state()
 const baseline=saveLocalAcademyWorkspace(local,draft,null)
 assert.equal(saveLocalAcademyWorkspace(local,draft,null),baseline)
 draft.setup.teachers=[{id:'draft',values:{name:'Kept draft'}}]
 const failed={getItem:local.getItem,setItem(){throw Error('quota')}}
 assert.throws(()=>saveLocalAcademyWorkspace(failed,draft,baseline),/quota/)
 assert.equal(local.getItem(key),baseline)
 const saved=saveLocalAcademyWorkspace(local,draft,baseline)
 assert.equal(JSON.parse(saved).setup.teachers[0].values.name,'Kept draft')
})
function scenario(permissions=['staff.read','staff.manage']) { return { authUser:{id:'auth'}, fixtures: { tenant_memberships:[{id:'member',tenant_id:HEAD,person_id:'person',auth_user_id:'auth',role_id:'role',status:'active'}],roles:[{id:'role',tenant_id:HEAD,key:'admin'}],role_permissions:permissions.map((_,i)=>({role_id:'role',permission_id:String(i)})), permissions:permissions.map((key,i)=>({id:String(i),key})),tenants:[{id:HEAD}] } } }
const request=(body,tenant=HEAD)=>new Request(`http://synthetic.invalid/api/academy/workspace?tenant=${tenant}`,body===undefined?undefined:{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
test('workspace denies anonymous and demo writes without database mutations',async()=>{
 const harness=createHarness(); const route=harness.load('app/api/academy/workspace/route.ts')
 harness.setScenario({}); assert.equal((await route.PUT(request({}))).status,401); assert.equal(harness.getWrites().length,0)
 harness.setScenario({actor:{access:{kind:'demo',tenantId:DEMO}}}); assert.equal((await route.PUT(request({},DEMO))).status,403); assert.equal(harness.getWrites().length,0)
})
test('workspace uses tenant-scoped load and revision-checked RPC; rejects samples and conflicts',async()=>{
 const harness=createHarness(); const route=harness.load('app/api/academy/workspace/route.ts')
 const base=scenario(); harness.setScenario({...base,fixtures:{...base.fixtures,academy_workspaces:[{tenant_id:HEAD,revision:4,state:state()}]}})
 assert.equal((await (await route.GET(request())).json()).revision,4)
 assert.ok(harness.getQueries().find(q=>q.table==='academy_workspaces').filters.some(f=>f[0]==='eq'&&f[1]==='tenant_id'&&f[2]===HEAD))
  harness.setScenario({...base,rpcResults:{save_authorized_academy_workspace:{revision:5}}})
 assert.equal((await route.PUT(request({revision:4,state:state()}))).status,200)
  const rpc=harness.getQueries().find(q=>q.table==='save_authorized_academy_workspace'); assert.equal(rpc.payload.p_tenant,HEAD); assert.equal(rpc.payload.p_revision,4)
  assert.equal(rpc.payload.p_actor,'member'); assert.equal(rpc.payload.p_auth_source,'supabase')
  harness.setScenario({...base,rpcResults:{save_authorized_academy_workspace:{conflict:true,revision:5}}}); assert.equal((await route.PUT(request({revision:4,state:state()}))).status,409)
 const sample=state(); sample.snapshot.data.demoSchool=true; harness.setScenario(base)
 assert.equal((await route.PUT(request({revision:0,state:sample}))).status,400); assert.equal(harness.getWrites().length,0)
 harness.setScenario(scenario(['staff.read'])); assert.equal((await route.PUT(request({revision:0,state:state()}))).status,403)
})
test('workspace refuses cross-account selection and failed authority checks before domain reads or writes',async()=>{
 const harness=createHarness(), route=harness.load('app/api/academy/workspace/route.ts')
 for (const operation of ['GET','PUT']) {
  harness.setScenario(scenario())
  const response=await route[operation](request(operation==='PUT'?{revision:0,state:state()}:undefined,DEMO))
  assert.equal(response.status,403)
  assert.ok(!harness.getQueries().some(q=>['academy_workspaces','save_academy_workspace','save_authorized_academy_workspace'].includes(q.table)))
  const base=scenario()
  harness.setScenario({...base,errors:{tenant_memberships:{message:'Synthetic membership unavailable'}}})
  assert.notEqual((await route[operation](request(operation==='PUT'?{revision:0,state:state()}:undefined))).status,200)
  assert.equal(harness.getWrites().length,0)
 }
})

test('workspace authorization gate fails closed without falling back to the old writer',async()=>{
 const harness=createHarness(),route=harness.load('app/api/academy/workspace/route.ts'),base=scenario()
 for(const [error,status] of [[{code:'42501',message:'private DB detail'},403],[{code:'PGRST202',message:'routine absent'},503]]) {
  harness.setScenario({...base,rpcErrors:{save_authorized_academy_workspace:error}})
  const response=await route.PUT(request({revision:4,state:state()}))
  assert.equal(response.status,status)
  assert.ok(!(await response.text()).includes(error.message))
  assert.ok(!harness.getQueries().some(q=>q.table==='save_academy_workspace'))
 }
 for(const data of [null,{}, {revision:4},{revision:6},{revision:'5'}]) {
  harness.setScenario({...base,rpcResults:{save_authorized_academy_workspace:data}})
  assert.equal((await route.PUT(request({revision:4,state:state()}))).status,503)
 }
 for(const revision of [-1,1.5,Number.MAX_SAFE_INTEGER]) {
  harness.setScenario(base)
  assert.equal((await route.PUT(request({revision,state:state()}))).status,400)
  assert.ok(!harness.getQueries().some(q=>q.table==='save_authorized_academy_workspace'))
 }
})

test('migration restricts direct access and locks revisions before updating', () => {
 const fs=require('node:fs'), path=require('node:path')
 const sql=fs.readFileSync(path.join(__dirname,'../../supabase/migrations/202611140001_academy_workspace.sql'),'utf8')
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/)
 assert.match(sql,/REVOKE ALL ON public.academy_workspaces FROM anon, authenticated/)
 assert.match(sql,/FOR UPDATE/)
 assert.match(sql,/current_revision <> p_revision/)
 assert.match(sql,/REVOKE ALL ON FUNCTION.*FROM PUBLIC, anon, authenticated/)
})
test('canonical authority migration refuses known operational dependencies before altering its gate or ACLs', () => {
 const fs=require('node:fs'),path=require('node:path')
 const sql=fs.readFileSync(path.join(__dirname,'../../supabase/migrations/202611280001_academy_workspace_settings_authority.sql'),'utf8')
 for(const marker of ['save_academy_workspace_before_operational_policy','operational_onboarding_gateway','operational_resource_bindings','operational_calendar_series']) assert.ok(sql.includes(marker))
 assert.match(sql,/ERRCODE='55000'/)
 assert.ok(sql.indexOf('DO $preflight$')<sql.indexOf('CREATE FUNCTION public.save_authorized_academy_workspace'))
 assert.ok(sql.indexOf('$preflight$;')<sql.indexOf('REVOKE ALL ON FUNCTION'))
})
test('authorized writer rechecks operational compatibility and rejects missing membership status', () => {
 const fs=require('node:fs'),path=require('node:path')
 const sql=fs.readFileSync(path.join(__dirname,'../../supabase/migrations/202611280001_academy_workspace_settings_authority.sql'),'utf8')
 const gate=sql.slice(sql.indexOf('CREATE FUNCTION public.save_authorized_academy_workspace'))
 for(const marker of ['save_academy_workspace_before_operational_policy','operational_onboarding_gateway','operational_resource_bindings','operational_calendar_series']) assert.ok(gate.includes(marker))
 assert.ok(gate.indexOf('lock-order reconciliation')<gate.indexOf('FOR SHARE OF m,r'))
 assert.match(gate,/NOT FOUND OR member_status IS NULL/)
})
test('family makeup slots exclude persisted duties and release cancelled coverage', () => {
 const harness=createHarness()
 const {createDemoWorkspace}=harness.load('lib/academy/odeon-demo-workspace.ts')
 const {makeupSlots}=harness.load('lib/academy/academy-makeup-preview.ts')
 const {data}=createDemoWorkspace(), student=data.students[0], enrollment=student.enrollments[0]
 const makeup={id:'m',lessonId:'l',studentId:student.id,enrollmentId:enrollment.id,date:'2026-11-04',duration:enrollment.duration,program:enrollment.program,teacher:enrollment.teacher,service:enrollment.service}
 const slots=makeupSlots(data,{items:[],absences:[]},makeup,'2026-11-11',enrollment.program,false)
 assert.ok(slots.length>0)
 const target=slots[0]
 const blocked={...data,calendarBookings:[{id:'d',kind:'admin',teacherName:target.teacher,date:'2026-11-04',time:target.time,duration:enrollment.duration,repeat:'weekly',until:'2026-11-18',status:'Scheduled'}]}
 assert.ok(!makeupSlots(blocked,{items:[],absences:[]},makeup,target.date,enrollment.program,false).some(slot=>slot.time===target.time&&slot.teacher===target.teacher))
 blocked.calendarBookings[0].status='Cancelled'
 assert.ok(makeupSlots(blocked,{items:[],absences:[]},makeup,target.date,enrollment.program,false).some(slot=>slot.time===target.time&&slot.teacher===target.teacher))
})

test('HTML 404 and sign-in responses produce actionable errors instead of JSON syntax errors', async () => {
 const {readAcademyWorkspaceResponse}=h.load('lib/academy/academy-workspace-storage.ts')
 await assert.rejects(()=>readAcademyWorkspaceResponse(new Response('<!DOCTYPE html><html>Not found</html>',{status:404,headers:{'content-type':'text/html'}})),/not available on this preview/)
 await assert.rejects(()=>readAcademyWorkspaceResponse(new Response('<html>Sign in</html>',{status:200,headers:{'content-type':'text/html'}})),/sign in again/)
 await assert.rejects(()=>readAcademyWorkspaceResponse(Response.json({error:'Not authorized'},{status:403})),/Not authorized/)
 await assert.rejects(()=>readAcademyWorkspaceResponse(Response.json({revision:'bad'})),/invalid revision/)
 assert.equal((await readAcademyWorkspaceResponse(Response.json({revision:3,state:null}))).revision,3)
})

test('only an explicit owner booking can issue an account invoice at the saved room rate',async()=>{
 const base=scenario(), current=state()
 base.fixtures.roles[0].key='owner'
 current.snapshot.data.demoSchool=false
 current.setup.teachers=[{id:'engineer',values:{engineeringLevel:'1'}}]
 current.setup.services=[{id:'studio',values:{name:'Studio session',bookingKind:'room',durations:'30,60',durationPrices:'[{"minutes":60,"price":"85.50"}]'}}]
 current.setup.locations=[{id:'academy',values:{},rooms:[{id:'room',serviceIds:['studio']}]}]
 const booking={id:'b',kind:'studio',duration:60,date:'2027-01-07',time:'15:00',teacherId:'engineer',roomId:'room',repeat:'once',status:'Scheduled'}
 const next=structuredClone(current)
 next.snapshot.data.calendarBookings=[booking]
 const invoice={tenant:HEAD,booking:'b',account:'00000000-0000-4000-8000-000000000009',option:'studio::60',due:'2027-01-07',cents:8550}
 const env={CONTACT_BOOKING_INVOICES_ENABLED:'1',CONTACT_BILLING_WRITES_ENABLED:'1',ENABLE_CONNECTED_SCHOOL_ONBOARDING:'true'}
 async function send(overrides={},flags={},role='owner'){
   const harness=createHarness()
   harness.setScenario({...base,env:{...env,...flags},fixtures:{...base.fixtures,roles:[{...base.fixtures.roles[0],key:role}],academy_workspaces:[{tenant_id:HEAD,revision:4,state:current}]},rpcResults:{save_invoiced_booking:{revision:5}}})
   const route=harness.load('app/api/academy/workspace/route.ts')
   const req=request({revision:4,state:next,bookingInvoice:{...invoice,...overrides}})
   req.headers.set('origin','http://synthetic.invalid')
   const response=await route.PUT(req)
   const calls=harness.getQueries().filter(q=>q.table==='save_invoiced_booking')
   if(response.status!==200)assert.equal(calls.length,0)
   return {status:response.status,calls}
 }
 const ok=await send()
 assert.equal(ok.status,200)
 assert.equal(ok.calls[0].payload.p_charge.description,'Studio session · 60 min')
 assert.equal(ok.calls[0].payload.p_charge.cents,8550)
 const other={...booking,id:'other',time:'14:30',teacherId:'different'}
 current.snapshot.data.calendarBookings=[other]
 assert.equal((await send()).status,422)
 current.snapshot.data.calendarBookings=[]
 next.snapshot.data.calendarBookings.push({...other,roomId:'other',teacherId:'engineer',time:'15:30'})
 assert.equal((await send()).status,422)
 next.snapshot.data.calendarBookings.pop()
 assert.equal((await send({cents:1})).status,422)
 assert.equal((await send({tenant:DEMO})).status,403)
 assert.equal((await send({},{},'admin')).status,403)
 for(const flags of [{CONTACT_BOOKING_INVOICES_ENABLED:'0'},{CONTACT_BILLING_WRITES_ENABLED:'0'},{OPUS_BILLING_READ_TENANT:HEAD},{ACCOUNT_DATA_REVIEW_READ_ONLY:'1'}]){
   assert.equal((await send({},flags)).status,403)
 }
})

test('rehearsals only offer the matching room and length, excluding monthly tuition',()=>{
 const {bookingRates,bookingCharge}=h.load('lib/academy/booking-invoice.ts')
 const setup={locations:[{rooms:[{id:'a',serviceIds:['band']},{id:'b',serviceIds:[]}]}],services:[
  {id:'band',values:{name:'Band rehearsal',bookingKind:'rehearsal',durations:'60',planIds:'["monthly"]'}}],
  plans:[{id:'monthly',values:{kind:'Subscription',price:'120'}}]}
 const booking={id:'abc',roomId:'a',kind:'rehearsal',repeat:'once',status:'Scheduled',duration:60,date:'2027-01-03',time:'14:00'}
 const [rate]=bookingRates(setup,booking)
 assert.equal(rate.cents,null)
 const invoice={booking:booking.id,account:'00000000-0000-4000-8000-000000000009',option:rate.id,due:'2027-01-03',cents:3500}
 assert.equal(bookingCharge(setup,booking,invoice,[]).cents,3500)
 const payer='00000000-0000-4000-8000-000000000008'
 assert.equal(bookingCharge(setup,booking,{...invoice,payer},[]).payer,payer)
 assert.equal(bookingCharge(setup,booking,{...invoice,payer:'invalid'},[]),null)
 assert.equal(bookingCharge(setup,booking,invoice,[{...booking,id:'prior'}]),null)
 const blocked={...setup,resourceBlocks:[{values:{booking:JSON.stringify({...booking,id:'block',kind:'block',time:'14:30'})}}]}
 assert.equal(bookingCharge(blocked,booking,invoice,[]),null)
 const check=edits=>bookingCharge(setup,booking,invoice,[{...booking,id:'prior',...edits}])
 const weekly={repeat:'weekly',date:'2026-12-27',until:booking.date,time:'13:30'}
 for(const edits of [{time:'13:30'},{time:'14:30'},{time:'13:00',duration:180},weekly]){
  assert.equal(check(edits),null)
 }
 for(const edits of [{time:'13:00'},{time:'15:00'},{roomId:'b'},{status:'Cancelled'},
  {...weekly,until:'2027-01-02'},{...weekly,date:'2026-12-28'},{kind:'block',publicOnly:true}]){
  assert.equal(check(edits).cents,3500)
 }
 for(const edits of [{time:'05:30'},{time:'21:30'},{duration:30},{roomId:'b'},{kind:'lesson'},{repeat:'weekly'},{status:'Cancelled'}]){
  assert.equal(bookingCharge(setup,{...booking,...edits},invoice,[]),null)
 }
})

test('a confirmed booking invoice never rides along with a later autosave',async()=>{
 const {createAcademyWorkspaceWriter}=h.load('lib/academy/academy-workspace-writer.ts')
 const bodies=[]
 const writer=createAcademyWorkspaceWriter({tenant:HEAD,state:state(),revision:4,onError:assert.fail,onStatus(){},
   request:async(_,init)=>{
    const body=JSON.parse(init.body)
    bodies.push(body)
    return Response.json({revision:body.revision+1})
   }})
 const next=state()
 next.snapshot.data.calendarBookings=[{id:'first'}]
 const saving=writer.save(next,{booking:'first'})
 assert.equal(await writer.save(next,{booking:'second'}),false)
 assert.equal(await saving,true)
 next.snapshot.data.calendarBookings.push({id:'another'})
 await writer.enqueue(next)
 assert.deepEqual(bodies.map(b=>b.bookingInvoice?.booking),['first',undefined])
 assert.deepEqual(bodies.map(b=>b.revision),[4,5])
})

test('Calendar checks one booking in the signed-in school and only shows amounts to the owner', async () => {
 const env={CONTACT_BOOKING_INVOICES_ENABLED:'1',CONTACT_BILLING_WRITES_ENABLED:'1',ENABLE_CONNECTED_SCHOOL_ONBOARDING:'true'}
 async function check(role,result,flags={},error){
   const harness=createHarness(),base=scenario()
   base.fixtures.roles[0].key=role
   harness.setScenario({...base,env:{...env,...flags},rpcResults:{booking_invoice_review:result},rpcErrors:{booking_invoice_review:error}})
   const route=harness.load('app/api/academy/workspace/route.ts')
   const res=await route.GET(new Request(request().url+'&bookingReview=studio%3A1'))
   const calls=harness.getQueries().filter(q=>q.table==='booking_invoice_review')
   if(flags.CONTACT_BOOKING_INVOICES_ENABLED==='0')assert.equal(calls.length,0)
   else {
    assert.equal(calls.length,1)
    assert.equal(calls[0].payload.p_tenant,HEAD)
    assert.equal(calls[0].payload.p_booking,'studio:1')
    assert.equal(calls[0].payload.p_actor,'member')
   }
   assert.match(res.headers.get('cache-control'),/no-store/)
   return res.json()
 }
 const result={linked:true,amount:7500,paid:1500}
 const review={...result,cancellation:{action:'review'}}
 assert.deepEqual(await check('owner',result),review)
 const waiver={action:'waive',timely:true,waive:6000,credit:1500,refund:0}
 const valid={...result,cancellation:waiver}
 assert.deepEqual(await check('owner',valid),valid)
 assert.deepEqual(await check('admin',valid),{linked:true})
 for(const invalid of [{waive:7500},{refund:1500},{timely:null},{credit:0}])
  assert.deepEqual(await check('owner',{...result,cancellation:{...waiver,...invalid}}),review)
 assert.deepEqual(await check('admin',result),{linked:true})
 assert.deepEqual(await check('owner',result,{CONTACT_BILLING_WRITES_ENABLED:'0'}),{linked:true})
 assert.deepEqual(await check('owner',result,{CONTACT_BOOKING_INVOICES_ENABLED:'0'}),{enabled:false})
 assert.deepEqual(await check('owner',null,{}, {code:'PGRST202'}),{unavailable:true})
 assert.deepEqual(await check('owner',{linked:false}),{linked:false})
})
test('only an explicit unbilled result or disabled feature permits ordinary cancellation',()=>{
 const {bookingReviewLabel:label,readBookingReview:read}=h.load('lib/academy/booking-review.ts')
 for(const invalid of [null,{}, {unavailable:true},{linked:'false'}])assert.equal(read(invalid),'unavailable')
 assert.equal(read({linked:false}),'unbilled')
 assert.equal(read({enabled:false}),'unbilled')
 assert.equal(read({linked:true,amount:5000,paid:6000}),'linked')
 assert.equal(label(read({linked:true,amount:5000,paid:0})),'$50.00 due')
 assert.equal(label(read({linked:true,amount:5000,paid:1000})),'$10.00 paid · $40.00 due')
 assert.equal(label(read({linked:true,amount:5000,paid:5000})),'$50.00 paid')
})

test('one-time bookings use the selected school service and never a recurring tuition rate',()=>{
 const {bookingRates,bookingCharge,serviceOptions}=h.load('lib/academy/booking-invoice.ts')
 const setup={locations:[],teachers:[],services:[
   {id:'guitar',values:{name:'Guitar setup',ownPrice:'Has its own price',price:'45',durations:'45'}},
   {id:'dj',values:{name:'DJ',bookingKind:'service',price:'150',durations:'60'}},
   {id:'disabled',values:{name:'Inactive',bookingKind:'service',enabled:'No'}},
   {id:'lesson',values:{name:'Lessons',bookingKind:'lesson',ownPrice:'Has its own price',price:'99'}},
   {id:'monthly',values:{name:'Monthly',planIds:'["plan"]'}}],
   plans:[{id:'plan',values:{kind:'Subscription',price:'100'}}]}
 const booking={id:'one',kind:'service',serviceId:'guitar',roomId:'',teacherId:'',date:'2027-01-04',time:'13:00',duration:45,repeat:'once',status:'Scheduled'}
 assert.deepEqual(Array.from(serviceOptions(setup),s=>s.id),['guitar','dj'])
 const [rate]=bookingRates(setup,booking)
 const invoice={booking:'one',option:rate.id,cents:4500,account:'00000000-0000-4000-8000-000000000009',due:booking.date}
 assert.equal(bookingCharge(setup,booking,invoice,[{...booking,id:'other'}]).service,'guitar')
 assert.equal(bookingCharge(setup,booking,{...invoice,cents:1},[]),null)
 for(const edit of [{serviceId:'dj',duration:60},{roomId:'unknown'},{duration:30},{serviceId:'monthly'}])
   assert.equal(bookingCharge(setup,{...booking,...edit},invoice,[]),null)
})

test('a service order saves independently of lesson levels, plans and scheduling',()=>{
 const {validateSetup,setupAreas,savedServicePricing}=h.load('lib/school-setup-content.ts')
 const {orderPrice}=h.load('lib/academy/service-order.ts')
 const area=setupAreas.find(a=>a.id==='services')
 const saved=savedServicePricing({bookingKind:'order',name:'Guitar setup',orderRate:'45.50',orderBasis:'fixed',invoiceTiming:'completion',planIds:'["monthly"]'})
 assert.ok(Array.isArray(h.load('lib/school-setup-content.ts').visibleFields(area,saved)))
 assert.equal(validateSetup(area,saved),null)
 assert.equal(saved.durations,'')
 assert.equal(saved.planIds,'[]')
 assert.equal(orderPrice(saved,'1').cents,4550)
 assert.equal(orderPrice(saved,'2'),null)
 assert.equal(orderPrice({...saved,orderBasis:'hour'},'90').cents,6825)
 assert.equal(orderPrice({...saved,orderBasis:'day'},'3').cents,13650)
 for(const edit of [{orderRate:'-1'},{orderBasis:'month'},{invoiceTiming:''},{orderRate:'0.0001'}]) assert.ok(validateSetup(area,{...saved,...edit}))
})

test('service order actions require an enabled owner and a matching school and origin',async()=>{
 const id='00000000-0000-4000-8000-000000000009'
 async function send(role='owner',tenant=HEAD,origin='http://synthetic.invalid',enabled='1'){
  const harness=createHarness(), base=scenario()
  base.fixtures.roles[0].key=role
  harness.setScenario({...base,env:{CONTACT_BOOKING_INVOICES_ENABLED:enabled,CONTACT_BILLING_WRITES_ENABLED:'1',ENABLE_CONNECTED_SCHOOL_ONBOARDING:'true'},rpcResults:{service_order_action:{id,invoice:id}}})
  const route=harness.load('app/api/academy/workspace/route.ts')
  const response=await route.POST(new Request(request().url,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({id,op:'complete',tenant,cents:1})}))
  const calls=harness.getQueries().filter(q=>q.table==='service_order_action')
  if(response.ok){
    assert.equal(calls.length,1)
    assert.equal(calls[0].payload.p_actor,'member')
    assert.equal(calls[0].payload.p_tenant,HEAD)
    assert.equal(calls[0].payload.p_action.cents,undefined)
  }else assert.equal(calls.length,0)
  return response.status
 }
 assert.equal(await send(),200)
 assert.equal(await send('admin'),403)
 assert.equal(await send('owner',DEMO),400)
 assert.equal(await send('owner',HEAD,'http://other.invalid'),403)
 assert.equal(await send('owner',HEAD,undefined,'0'),403)
})

test('service order creation sends the selected payer id without accepting a recipient name', async () => {
  const harness = createHarness(), base = scenario()
  const id = '00000000-0000-4000-8000-000000000009'
  const payer = '00000000-0000-4000-8000-000000000008'
  base.fixtures.roles[0].key = 'owner'
  harness.setScenario({ ...base, env: { CONTACT_BOOKING_INVOICES_ENABLED: '1', CONTACT_BILLING_WRITES_ENABLED: '1', ENABLE_CONNECTED_SCHOOL_ONBOARDING: 'true' }, rpcResults: { service_order_action: { id } } })
  const route = harness.load('app/api/academy/workspace/route.ts')
  const response = await route.POST(new Request(request().url, {
    method: 'POST', headers: { origin: 'http://synthetic.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ id, op: 'create', tenant: HEAD, payer, serviceRecipient: { name: 'Fake' } }),
  }))
  assert.equal(response.status, 200)
  const action = harness.getQueries().find(q => q.table === 'service_order_action').payload.p_action
  assert.equal(action.payer, payer)
  assert.equal(action.serviceRecipient, undefined)
})

test('service payer verification requires explicit holder, revision, native owner and matching tenant', async () => {
  const account = '00000000-0000-4000-8000-000000000008'
  const person = '00000000-0000-4000-8000-000000000009'
  const command = { tenant: HEAD, account, person, op: 'verifyServicePayer', revision: null }
  async function run(body, role = 'owner', flags = {}, error) {
    const harness = createHarness(), base = scenario()
    base.fixtures.roles[0].key = role
    const rpc = 'manage_service_invoice_payers'
    harness.setScenario({ ...base, env: { CONTACT_BOOKING_INVOICES_ENABLED: '1', CONTACT_BILLING_WRITES_ENABLED: '1',
      ENABLE_CONNECTED_SCHOOL_ONBOARDING: 'true', ...flags }, rpcResults: { [rpc]: body ? { verified: body.op === 'verifyServicePayer' } : [] },
      rpcErrors: { [rpc]: error } })
    const route = harness.load('app/api/academy/workspace/route.ts')
    const response = body ? await route.POST(new Request(request().url, { method: 'POST',
      headers: { origin: 'http://synthetic.invalid', 'content-type': 'application/json' }, body: JSON.stringify(body) }))
      : await route.GET(new Request(request().url + '&servicePayers=' + account))
    const calls = harness.getQueries().filter(q => q.table === rpc)
    if (response.ok || error) {
      assert.equal(calls.length, 1)
      assert.equal(calls[0].payload.p_actor, 'member')
      assert.equal(calls[0].payload.p_tenant, HEAD)
      assert.equal(calls[0].payload.p_account, account)
      assert.equal(calls[0].payload.p_op, body ? (body.op === 'verifyServicePayer' ? 'verify' : 'revoke') : 'list')
    } else assert.equal(calls.length, 0)
    return response.status
  }
  assert.equal(await run(), 200)
  assert.equal(await run({ ...command, actor: 'fake' }), 200)
  assert.equal(await run({ ...command, op: 'revokeServicePayer', revision: person }), 200)
  assert.equal(await run(command, 'admin'), 403)
  assert.equal(await run(command, 'owner', { OPUS_BILLING_READ_TENANT: HEAD }), 403)
  assert.equal(await run({ ...command, tenant: DEMO }), 400)
  assert.equal(await run({ ...command, revision: undefined }), 400)
  assert.equal(await run(command, 'owner', {}, { code: 'PT409' }), 409)
})

test('service payer changes send only the order, selected payer and expected revision', async () => {
  const id = '00000000-0000-4000-8000-000000000009'
  const payer = '00000000-0000-4000-8000-000000000008'
  const harness = createHarness(), base = scenario()
  base.fixtures.roles[0].key = 'owner'
  harness.setScenario({ ...base, env: { CONTACT_BOOKING_INVOICES_ENABLED: '1', CONTACT_BILLING_WRITES_ENABLED: '1',
    ENABLE_CONNECTED_SCHOOL_ONBOARDING: 'true' }, rpcResults: { service_order_action: { id } } })
  const route = harness.load('app/api/academy/workspace/route.ts')
  const send = edits => route.POST(new Request(request().url, { method: 'POST',
    headers: { origin: 'http://synthetic.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ tenant: HEAD, op: 'reassign', account: 'other', cents: 1, id, payer, ...edits }) }))
  assert.equal((await send({})).status, 400)
  assert.equal((await send({ revision: null, payer: '' })).status, 400)
  assert.equal((await send({ revision: null })).status, 200)
  assert.equal((await send({ op: 'issue', revision: id })).status, 200)
  const calls = harness.getQueries().filter(q => q.table === 'service_order_action')
  assert.deepEqual(JSON.parse(JSON.stringify(calls.map(q => q.payload.p_action))), [
    { id, op: 'reassign', payer, revision: null }, { id, op: 'issue', revision: id },
  ])
})

test('ODE-119: distinguishes missing school terms acceptance from payer errors on booking and service order routes', async () => {
  const id = '00000000-0000-4000-8000-000000000009'
  const account = '00000000-0000-4000-8000-000000000008'

  async function callOrder(errorMessage) {
    const harness = createHarness(), base = scenario()
    base.fixtures.roles[0].key = 'owner'
    harness.setScenario({
      ...base,
      env: { CONTACT_BOOKING_INVOICES_ENABLED: '1', CONTACT_BILLING_WRITES_ENABLED: '1', ENABLE_CONNECTED_SCHOOL_ONBOARDING: 'true' },
      rpcErrors: { service_order_action: { code: 'PT412', message: errorMessage } },
    })
    const route = harness.load('app/api/academy/workspace/route.ts')
    const res = await route.POST(new Request(request().url, {
      method: 'POST',
      headers: { origin: 'http://synthetic.invalid', 'content-type': 'application/json' },
      body: JSON.stringify({ id, op: 'complete', tenant: HEAD }),
    }))
    return { status: res.status, body: await res.json() }
  }

  const termsRes = await callOrder('Family terms required')
  assert.equal(termsRes.status, 409)
  assert.match(termsRes.body.error, /accept the school terms/i)

  const payerRes = await callOrder('check invoice payer')
  assert.equal(payerRes.status, 409)
  assert.match(payerRes.body.error, /check the payer/i)

  // Verify bookingCharge rechecks school closures, teacher availability, and time off
  const { bookingRates, bookingCharge } = h.load('lib/academy/booking-invoice.ts')
  const booking = { id: 'one', kind: 'service', serviceId: 'guitar', roomId: 'r1', teacherId: 't1', date: '2027-01-04', time: '13:00', duration: 45, repeat: 'once', status: 'Scheduled' }
  const baseSetup = {
    locations: [{ id: 'loc1', rooms: [{ id: 'r1', allServices: true, serviceIds: [] }] }],
    teachers: [{
      id: 't1',
      values: {
        availability: JSON.stringify([{ id: 'a1', day: 0, from: 720, to: 1020 }]), // Monday 12:00-17:00
        timeOff: '[]',
      },
    }],
    services: [{ id: 'guitar', values: { name: 'Guitar setup', ownPrice: 'Has its own price', price: '45', durations: '45' } }],
    policies: [{ id: 'p1', values: { closures: '[]' } }],
  }
  const [rate] = bookingRates(baseSetup, booking)
  const invoice = { booking: 'one', option: rate.id, cents: 4500, account, due: booking.date }

  assert.equal(bookingCharge(baseSetup, booking, invoice, []).cents, 4500)

  // School closure on booking date rejects invoicing
  const closedSetup = { ...baseSetup, policies: [{ id: 'p1', values: { closures: JSON.stringify([{ start: '2027-01-04', end: '2027-01-05', location: 'all' }]) } }] }
  assert.equal(bookingCharge(closedSetup, booking, invoice, []), null)

  // Teacher time off on booking date rejects invoicing
  const timeOffSetup = {
    ...baseSetup,
    teachers: [{ ...baseSetup.teachers[0], values: { ...baseSetup.teachers[0].values, timeOff: JSON.stringify([{ id: 'to1', start: '2027-01-04', end: '2027-01-04' }]) } }],
  }
  assert.equal(bookingCharge(timeOffSetup, booking, invoice, []), null)

  // Outside teacher saved hours rejects invoicing
  assert.equal(bookingCharge(baseSetup, { ...booking, time: '10:00' }, invoice, []), null)

  // CalendarBookingModal defaults non-lesson one-off work to À-la-carte
  const nodeFs = require('node:fs')
  const nodePath = require('node:path')
  const modalSource = nodeFs.readFileSync(nodePath.resolve(__dirname, '..', '..', 'components/academy/odeon-demo/CalendarBookingModal.tsx'), 'utf8')
  assert.match(modalSource, /arrangement:\s*initialKind === 'lesson' \? 'Monthly subscription' : 'À-la-carte'/)
  assert.match(modalSource, /arrangement:\s*kindNext === 'lesson' && !single \? 'Monthly subscription' : 'À-la-carte'/)
})


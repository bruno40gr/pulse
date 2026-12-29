/* eslint-disable @typescript-eslint/no-require-imports -- Offline route fixtures. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const url = 'https://synthetic.invalid/api/academy/operational-calendar/makeups?tenant=' + HEAD
const preview = { view:'self', action:'preview', credit:HEAD, requestId:DEMO, start:'2028-02-17T14:00' }
function setup(role, enabled=true, failure=false) {
  const h = createHarness()
  h.setScenario({ authUser:role ? {id:'login'} : null, env:{ENABLE_PRIVATE_MAKEUPS:String(enabled),ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS:'true'},
    fixtures:{tenant_memberships:[{id:'member',tenant_id:HEAD,person_id:'person',auth_user_id:'login',role_id:'r',status:'active'}],
      roles:[{id:'r',tenant_id:HEAD,key:role}]},
    rpcResult:({name})=>failure ? {error:{code:'PT409',message:'private details'}} : name==='private_makeup_times' ? {data:{times:[preview.start],internal:true}} : {data:{review:{outcome:'booked'}}} })
  const route=h.load('app/api/academy/operational-calendar/makeups/route.ts')
  return { post:(body,origin='https://synthetic.invalid')=>route.POST(new Request(url,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)})),
    calls:()=>h.getQueries().filter(q=>q.operation==='rpc') }
}
test('makeups derive identity from a verified login and reject authority supplied by a client',async()=>{
  const {post,calls}=setup('member')
  for (const extra of [{account:HEAD},{actor:HEAD},{tenant:DEMO},{cancel:HEAD},{review:{}},{start:'noon'}])
    assert.equal((await post({...preview,...extra})).status,400)
  assert.equal((await post({...preview,view:'staff'})).status,403)
  assert.equal((await post(preview,'https://foreign.invalid')).status,403)
  assert.equal(calls().length,0)
  assert.equal((await post(preview)).status,200)
  const q=calls()[0]
  assert.equal(q.table,'private_makeup_gateway')
  assert.equal(q.payload.p_member,'member')
  assert.equal(q.payload.p_login,'login')
  assert.equal(q.payload.p_self,true)
  assert.equal(q.payload.p_account,null)
})
test('staff list is bounded and confirmation needs a preview',async()=>{
  const {post,calls}=setup('owner')
  const list={view:'staff',action:'list'}
  assert.equal((await post(list)).status,400)
  assert.equal((await post({...list,enrollment:HEAD})).status,200)
  assert.equal((await post({...list,account:HEAD,student:DEMO})).status,200)
  const confirm={...preview,action:'confirm',view:'staff'}
  assert.equal((await post(confirm)).status,400)
  assert.equal((await post({...confirm,review:{outcome:'booked'}})).status,200)
  assert.equal(calls().length,3)
  assert.equal(calls()[2].payload.p_self,false)
})
test('disabled and unsigned requests fail closed and stale reviews disclose no database details',async()=>{
  assert.equal((await setup('owner',false).post(preview)).status,404)
  assert.equal((await setup(null).post(preview)).status,401)
  const res=await setup('member',true,true).post(preview)
  assert.equal(res.status,409)
  assert.doesNotMatch(await res.text(),/private details/)
})

test('time search accepts only a credit and a real local minute, returns only times',async()=>{
  const {post,calls}=setup('member')
  const times={view:'self',action:'times',credit:HEAD,start:preview.start}
  for (const extra of [{actor:HEAD},{account:HEAD},{requestId:DEMO},{cancel:HEAD},{start:'2028-02-30T14:00'}])
    assert.equal((await post({...times,...extra})).status,400)
  assert.equal(calls().length,0)
  const result=await post(times)
  assert.equal(result.status,200)
  assert.deepEqual(await result.json(),{times:[preview.start]})
  assert.equal(calls()[0].payload.p_login,'login')
  assert.equal(calls()[0].payload.p_self,true)
  assert.equal((await setup('member',true,true).post(times)).status,503)
})

test('weekly references require one credit and a Monday, never a caller-selected account',async()=>{
  const {post,calls}=setup('member')
  const body={view:'self',action:'week',credit:HEAD,start:'2028-02-14T00:00'}
  for (const extra of [{account:DEMO},{student:HEAD},{start:'2028-02-15T00:00'},{start:'2028-02-14T00:01'},{credit:null}])
    assert.equal((await post({...body,...extra})).status,400)
  assert.equal(calls().length,0)
  assert.equal((await post(body)).status,200)
  assert.equal(calls()[0].payload.p_self,true)
  assert.equal(calls()[0].payload.p_account,null)
  assert.equal(calls()[0].payload.p_action,'week')
})

test('Calendar follows only the saved makeup, using the school date on the refreshed lesson', () => {
  const { bookedMakeupDate } = createHarness().load('lib/academy/beta-academy-calendar.ts')
  const lesson = { id: HEAD, kind: 'lesson', privateMakeup: true, status: 'Scheduled', date: '2028-02-24', originalDate: '2028-02-15' }
  const sibling = { ...lesson, id: DEMO, date: '2028-02-16' }
  assert.equal(bookedMakeupDate([sibling, lesson], HEAD), lesson.date)
  assert.equal(bookedMakeupDate([sibling], HEAD), undefined)
  for (const change of [{ status: 'cancelled' }, { kind: 'event' }, { privateMakeup: false }]) {
    assert.equal(bookedMakeupDate([{ ...lesson, ...change }], HEAD), undefined)
  }
})

test('an occurrence cancellation cannot bypass policy through apply or change scope',async()=>{
  const h=createHarness()
  h.setScenario({authUser:{id:'login'},env:{ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS:'true'},
    fixtures:{tenant_memberships:[{id:'member',tenant_id:HEAD,person_id:'person',auth_user_id:'login',role_id:'r',status:'active'}],
      roles:[{id:'r',tenant_id:HEAD,key:'owner'}]},rpcResult:()=>({data:{makeup:{owed:false}}})})
  const route=h.load('app/api/academy/operational-calendar/corrections/route.ts')
  const post=(action,scope='occurrence')=>route.POST(new Request(url.replace('makeups','corrections'),{method:'POST',
    headers:{'content-type':'application/json'},body:JSON.stringify({action,scope,series_id:HEAD,revision:1,
      reason:'Test',preview_fingerprint:'a'.repeat(64),patch:{occurrence_id:DEMO,status:'cancelled'}})}))
  assert.equal((await post('apply')).status,400)
  assert.equal((await post('cancel','series')).status,400)
  assert.equal((await post('cancel')).status,200)
  assert.deepEqual(h.getQueries().filter(q=>q.operation==='rpc').map(q=>q.table),['cancel_lesson_with_credit'])
})

test('attendance conflicts give staff a safe explanation without exposing private errors',async()=>{
  for (const [message,expected] of [['Review booked makeup',/booked or completed/],['Lesson has not started',/Wait until/],['private detail',/school policy/]]) {
    const h=createHarness()
    h.setScenario({authUser:{id:'login'},fixtures:{
      tenant_memberships:[{id:'member',tenant_id:HEAD,person_id:'person',auth_user_id:'login',role_id:'r',status:'active'}],
      roles:[{id:'r',tenant_id:HEAD,key:'owner'}],operational_calendar_occurrences:[{id:DEMO,tenant_id:HEAD}]},
      rpcResult:()=>({data:[{id:DEMO,student_person_ids:['student']}]}),
      queryResult:({table})=>table==='operational_lesson_attendance'?{error:{code:'PT409',message}}:null})
    const route=h.load('app/api/academy/teacher-day/route.ts')
    const response=await route.POST(new Request('https://synthetic.invalid/api/academy/teacher-day?tenant='+HEAD,{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'attendance',occurrence_id:DEMO,student_person_id:'student',status:'Present'})}))
    assert.equal(response.status,409)
    const result=await response.json()
    assert.match(result.error,expected)
    assert.doesNotMatch(result.error,/private detail/)
  }
})

/* eslint-disable @typescript-eslint/no-require-imports -- Node's built-in test runner executes these CommonJS fixtures directly. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { subscriptionCalendarOverlap: overlap } = require('./synthetic-harness.cjs').createHarness().load('lib/subscription-calendar-overlap.ts')
const id = n => `10000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const dates = ['2027-01-04','2027-01-11','2027-01-18','2027-01-25','2027-02-01','2027-02-08','2027-02-15']
const change = {tenant:id(1),student:id(2),enrollment:id(3),teacher:id(4),seriesId:id(5),revision:2,effectiveFrom:dates[0],minutes:60}
function entry(other=false, slot={}, extra={}) {
  const resources = {teacher_person_id:other?id(6):change.teacher,location:'Main',room:other?'B':'A',duration_minutes:30}
  const time = other?'16:30:00':'16:00:00'
  const days = other?dates.slice(-1):dates
  return {tenant:change.tenant,student:other?id(7):change.student,enrollment:other?id(8):change.enrollment,series:{
    id:other?id(9):change.seriesId,revision:2,timezone:'America/Los_Angeles',starts_on:days[0],through_date:dates.at(-1),
    source_subscription_id:'sub',source_client_id:'student',source_staff_id:'teacher',proposal_sha256:'fixture',
    segments:[{...resources,weekday:1,lesson_time:time,effective_from:days[0]}],
    occurrences:days.map((date,i)=>({...resources,id:id(other?20:10+i),original_date:date,wall_start:`${date}T${time}`,
      status:'confirmed',is_exception:false,...slot})),...extra}}
}
test('a longer lesson can first collide in week seven by instructor, room or student',()=>{
  const current = entry(), before = structuredClone(current)
  for (const booking of [entry(true,{teacher_person_id:change.teacher}),entry(true,{room:'A'}),{...entry(true),student:change.student}]) {
    assert.equal(overlap([current,booking],change),true)
    assert.equal(overlap([current,booking],{...change,minutes:30}),false)
  }
  assert.deepEqual(current,before)
})
test('ignore unrelated resources, cancellations and dates before the change',()=>{
  for (const slot of [{},{room:'A',location:'North'},{room:'A',status:'cancelled'}]) {
    assert.equal(overlap([entry(),entry(true,slot)],change),false)
  }
  const earlier = entry(true,{room:'A',original_date:dates[0],wall_start:`${dates[0]}T16:30:00`},{starts_on:dates[0]})
  assert.equal(overlap([entry(),earlier],{...change,effectiveFrom:dates[1]}),false)
})
test('unverified scope, schedule revisions, exceptions and empty coverage require review',()=>{
  for (const patch of [{tenant:id(50)},{student:id(51)},{enrollment:id(52)},{revision:1},{teacher:id(53)},
    {effectiveFrom:'2027-02-16'},{effectiveFrom:'2027-01-32'},{minutes:480}]) assert.equal(overlap([entry()],{...change,...patch}),null)
  for (const entries of [[entry(),entry()],[entry(false,{status:'cancelled'})],[entry(false,{is_exception:true})],
    [entry(),entry(true,{}, {timezone:'UTC'})],[entry(),{...entry(true),tenant:id(50)}]]) assert.equal(overlap(entries,change),null)
})
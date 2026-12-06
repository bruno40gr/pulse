/* eslint-disable @typescript-eslint/no-require-imports -- Offline strict initial-save response contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { validInitialRecurrenceResult: valid, validProvisionResult: bounded } = createHarness().load('lib/operational-calendar-provision.ts')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
function fixture(holds=[], preview=true) {
  const p = {enrollment_id:id(8),series_id:id(10),settings_revision:2,reason:'Reviewed schedule',starts_on:'2026-12-01',through_date:'2026-12-29',weekday:2,lesson_time:'17:00:00',duration_minutes:30,teacher_person_id:id(4),location_id:'location',room_id:'room',service_id:'piano',required_people:2}
  const e = {tenant_id:id(1),enrollment_id:id(8),revision:1,timezone:'America/Los_Angeles',starts_on:'2026-01-01',ends_on:null,holds,source_subscription_id:'sub',source_client_id:'client',source_staff_id:'staff',location:'School',room:'One'}
  const resource = {duration_minutes:30,teacher_person_id:id(4),location:'School',room:'One'}
  const dates = ['01','08','15','22','29'].map(d=>`2026-12-${d}`).filter(d=>!holds.some(h=>`${d}T17:00:00`<h.ends_at && `${d}T17:30:00`>h.starts_at))
  const r = {...(preview?{version:1,fingerprint:'a'.repeat(64)}:{}),settings_revision:3,series:{id:id(10),revision:0,timezone:e.timezone,starts_on:p.starts_on,through_date:p.through_date,source_subscription_id:'sub',source_client_id:'client',source_staff_id:'staff',proposal_sha256:'b'.repeat(64),segments:[{...resource,effective_from:p.starts_on,weekday:2,lesson_time:p.lesson_time}],occurrences:dates.map((d,i)=>({...resource,...(preview?{}:{id:id(30+i)}),original_date:d,wall_start:`${d}T17:00:00`,status:'confirmed',is_exception:false}))},recurrence:{revision:0,ends_on:null,materialized_through:p.through_date,generation_status:'ready',blocked_reason:null,lifecycle_revision:1,initial_window_state:dates.length?'lessons_booked':'held_no_bookings'}}
  return {p,e,r}
}
const partial = [{starts_at:'2026-12-08T17:15:00',ends_at:'2026-12-08T17:45:00'}]
const all = [{starts_at:'2026-12-01T00:00:00',ends_at:'2027-01-01T00:00:00'}]
test('ordinary initial previews/saves verify exact unheld dates, including zero-booking holds',()=>{
  for (const preview of [true,false]) for(const holds of [[],partial,all]) {
    const {p,e,r}=fixture(holds,preview)
    assert.equal(valid(r,p,preview,e,false),true)
    if(holds.length) assert.equal(bounded(r,p,preview),false,'Legacy guard remains strict')
  }
})
test('missing/extra/moved/cancelled lessons and mismatched resource identities fail closed',()=>{
  for(const change of [r=>r.series.occurrences.pop(),r=>r.series.occurrences.push({...r.series.occurrences[0],original_date:'2026-12-08',wall_start:'2026-12-08T17:00:00'}),r=>r.series.occurrences[0].status='cancelled',r=>r.series.occurrences[0].wall_start='2026-12-01T17:15:00',r=>r.series.source_staff_id='other',r=>r.series.timezone='Europe/London',r=>r.series.segments[0].room='Other',r=>r.series.occurrences[0].teacher_person_id=id(99)]) {
    const {p,e,r}=fixture(partial);change(r);assert.equal(valid(r,p,true,e,false),false)
  }
})
test('ongoing receipt must retain exact lifecycle, coverage and honest initial state',()=>{
  for(const patch of [{ends_on:'2026-12-29'},{lifecycle_revision:0},{materialized_through:'2027-01-31'},{initial_window_state:'held_no_bookings'},{generation_status:'blocked'},{blocked_reason:'conflict'},{revision:1},{authority:'owner'}]){
    const {p,e,r}=fixture(partial);Object.assign(r.recurrence,patch);assert.equal(valid(r,p,true,e,false),false)
  }
  const {p,e,r}=fixture(all);r.recurrence.initial_window_state='lessons_booked';assert.equal(valid(r,p,true,e,false),false)
})
test('malformed/untrusted lifecycle never makes missing lessons acceptable',()=>{
  for(const patch of [{revision:-1},{enrollment_id:id(99)},{timezone:'invalid'},{starts_on:'2026-12-02'},{ends_on:'2026-12-15'},{holds:null},{holds:[{starts_at:'bad',ends_at:'bad'}]},{holds:[{starts_at:'2026-12-08T17:15:01',ends_at:'2026-12-08T17:45:00'}]}]){
    const {p,e,r}=fixture(partial);Object.assign(e,patch);assert.equal(valid(r,p,true,e,false),false)
  }
  for(const value of [null,[],{},true]){const {p,e}=fixture();assert.equal(valid(value,p,true,e,false),false)}
})
test('preserved-time result requires exact approval, tenant and operator reason',()=>{
  const {p,e,r}=fixture(partial)
  assert.equal(valid(r,p,true,e,true),false)
  r.exception_review={enrollment_id:p.enrollment_id,review_revision:0,school_revision:2,approval:{version:1,tenant_id:e.tenant_id,enrollment_id:p.enrollment_id,student_id:id(6),teacher_person_id:p.teacher_person_id,source_subscription_id:'sub',source_client_id:'client',source_staff_id:'staff',service_id:'piano',location_id:'location',room_id:'room',timezone:e.timezone,weekday:2,lesson_time:p.lesson_time,duration_minutes:30,effective_from:p.starts_on,through_date:p.through_date,revision:0,approved_by_membership_id:id(2),reason:p.reason,revoked:false}}
  assert.equal(valid(r,p,true,e,true),true)
  r.exception_review.approval.tenant_id=id(99);assert.equal(valid(r,p,true,e,true),false)
})
test('explicit enrollment end is retained and cannot become a generated coverage end',()=>{
  const {p,e,r}=fixture()
  e.ends_on='2026-12-15';p.through_date='2026-12-15';r.series.through_date=p.through_date
  r.series.occurrences=r.series.occurrences.slice(0,3)
  r.recurrence.ends_on=e.ends_on;r.recurrence.materialized_through=p.through_date
  assert.equal(valid(r,p,true,e,false),true)
  r.recurrence.ends_on=null;assert.equal(valid(r,p,true,e,false),false)
})
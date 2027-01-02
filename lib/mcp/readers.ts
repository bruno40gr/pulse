import { supabaseAdmin } from '@/lib/supabase/admin'
import { bindMcpReadContext, type MembershipRequestContext } from '@/lib/request-context'
import { GET as readCalendar } from '@/app/api/academy/operational-calendar/route'
import { GET as readSchool } from '@/app/api/academy/enrollments/route'
import { validAcademyWorkspace } from '@/lib/academy/academy-workspace-storage'
import type { CalendarOccurrence } from '@/lib/academy/beta-academy-calendar'
import type { NativeSchool } from '@/lib/enrollment/native-enrollment'
import { isCurrentEnrollment } from '@/lib/current-enrollment'
import { isNonStudentBooking } from '@/lib/contact-kind'
import { isIsoDay, schoolLocalToday } from '@/lib/reporting-contract'
import { buildPaymentsReport, type PaymentsSourceAccount, type PaymentsQuickFilter } from '@/lib/reporting-payments'
import { buildIncomeReport, type IncomeSourceAccount, type IncomeViewMode } from '@/lib/reporting-income'
import { buildTuitionReport, type TuitionSourceSubscription } from '@/lib/reporting-tuition'
import { allowed, tools, validate, type Arguments } from './protocol'

function fail(): never { throw Error('Unverified source') }
function paged<T>(rows: T[], args: Arguments) {
  const page = Number(args.page ?? 1), limit = Number(args.limit ?? 25)
  return { rows: rows.slice((page-1)*limit,page*limit), pagination:{page,limit,totalRows:rows.length,hasMore:page*limit<rows.length} }
}
const match = (value: unknown, filter: unknown) => !filter || String(value ?? '').toLowerCase().includes(String(filter).toLowerCase())
function readRequest(context: MembershipRequestContext, path: string) {
  const url = new URL(path,'https://internal.invalid')
  url.searchParams.set('tenant',context.tenantId)
  const request = new Request(url)
  bindMcpReadContext(request,context)
  return request
}
async function workspace(context: MembershipRequestContext) {
  const result = await supabaseAdmin.from('academy_workspaces').select('state').eq('tenant_id',context.tenantId).maybeSingle()
  if (result.error || !validAcademyWorkspace(result.data?.state) || result.data.state.snapshot.data.demoSchool) return fail()
  const state = result.data.state
  const timezone = state.setup.school?.[0]?.values.timezone
  if (!timezone) return fail()
  new Intl.DateTimeFormat('en-US',{timeZone:timezone})
  const policy = JSON.parse(state.setup.calendarPolicy?.[0]?.values.policy || '{}')
  return {timezone, today: schoolLocalToday(new Date(),timezone), from:policy.commitments_reviewed_from, to:policy.commitments_reviewed_through}
}
async function calendar(context: MembershipRequestContext, args: Arguments) {
  const [info,response] = await Promise.all([workspace(context),readCalendar(readRequest(context,'/api/academy/operational-calendar'))])
  if (!response.ok || !isIsoDay(info.from) || !isIsoDay(info.to) || String(args.from)<info.from || String(args.to)>info.to) return fail()
  const data = await response.json()
  if (data.tenant !== context.tenantId || !data.availabilityComplete || data.eventsUnavailable || !Array.isArray(data.occurrences)) return fail()
  const records = (data.occurrences as CalendarOccurrence[]).filter(o=>o.date>=String(args.from) && o.date<=String(args.to))
  if (records.some(o=>!o.id || !isIsoDay(o.date) || !Array.isArray(o.studentIds) || !Array.isArray(o.studentNames) || !/^\d{2}:\d{2}$/.test(o.start) || !/^\d{2}:\d{2}$/.test(o.end) || o.end<=o.start)) return fail()
  const rows = records.filter(o=>(!args.student_id || o.studentIds.includes(String(args.student_id))) &&
    (!args.teacher_id || o.teacherId===args.teacher_id || o.teacherIds?.includes(String(args.teacher_id))) &&
    (!args.room_id || o.roomId===args.room_id) && match(o.program,args.program) &&
    (!args.kind || o.kind===args.kind) && (!args.status || o.status.toLowerCase()===String(args.status).toLowerCase()))
    .sort((a,b)=>(a.date+a.start+a.id).localeCompare(b.date+b.start+b.id))
  return {info,rows}
}
function scheduleRow(o: CalendarOccurrence) {
  return {id:o.id,date:o.date,start:o.start,end:o.end,kind:o.kind,program:o.program,format:o.serviceType,status:o.status,
    originalDate:o.originalDate,teacherId:o.teacherId,teacherName:o.teacherName,teacherIds:o.teacherIds,teacherNames:o.teacherNames,
    room:o.room,roomId:o.roomId,locationId:o.locationId,serviceId:o.serviceId,enrollmentId:o.enrollmentId,
    students:o.studentIds.map((id,i)=>({id,name:o.studentNames[i] || null})), recurring:o.recurring,privateMakeup:o.privateMakeup}
}
async function schedule(context: MembershipRequestContext,args: Arguments) {
  const {info,rows} = await calendar(context,args)
  const lessons=rows.filter(o=>o.kind==='lesson' && o.status==='Scheduled')
  const complete=rows.filter(o=>o.kind==='lesson').every(o=>['Scheduled','Cancelled'].includes(o.status)) && lessons.every(o=>o.studentIds.length>0 && o.studentIds.every(id=>id && id!=='null') && o.studentIds.length>=o.studentNames.length)
  return {source:'operational calendar', schoolDate:info.today,timezone:info.timezone,from:args.from,to:args.to,
    summary:{scheduledLessons:lessons.length,cancelledLessons:rows.filter(o=>o.kind==='lesson' && o.status==='Cancelled').length,
      distinctScheduledStudents:complete?new Set(lessons.flatMap(o=>args.student_id ? o.studentIds.filter(id=>id===args.student_id):o.studentIds)).size:null,rosterComplete:complete},...paged(rows.map(scheduleRow),args)}
}
async function attendance(context: MembershipRequestContext,args: Arguments) {
  const {info,rows}=await calendar(context,args)
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:info.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date())
  const ended=rows.filter(o=>o.kind==='lesson' && o.status==='Scheduled' && (o.date<info.today || o.date===info.today && o.end<=clock))
  if (ended.some(o=>!o.studentIds.length || o.studentIds.some(id=>!id || id==='null') || o.studentNames.length>o.studentIds.length)) return fail()
  const marks=new Map<string,string>()
  for(let i=0;i<ended.length;i+=100) {
    const result=await supabaseAdmin.from('operational_lesson_attendance').select('occurrence_id,student_person_id,status',{count:'exact'})
      .eq('tenant_id',context.tenantId).in('occurrence_id',ended.slice(i,i+100).map(o=>o.id))
    if(result.error || !result.data || result.count!==result.data.length) return fail()
    for(const mark of result.data) marks.set(mark.occurrence_id+':'+mark.student_person_id,mark.status)
  }
  const records=ended.flatMap(o=>o.studentIds.flatMap((id,i)=>{
    if(args.student_id && args.student_id!==id) return []
    const value=marks.get(o.id+':'+id)
    return [{occurrenceId:o.id,date:o.date,studentId:id,studentName:o.studentNames[i] || null,program:o.program,teacherId:o.teacherId,status:value==='Present'||value==='No-show'||value==='Excused absence'?value:'Unmarked'}]
  }))
  const counts=Object.fromEntries(['Present','No-show','Excused absence','Unmarked'].map(status=>[status,records.filter(r=>r.status===status).length]))
  return {source:'operational_lesson_attendance',timezone:info.timezone,from:args.from,to:args.to,finishedLessons:ended.length,counts,complete:counts.Unmarked===0,...paged(records,args)}
}
async function staff(context: MembershipRequestContext,args: Arguments) {
  const response=await readSchool(readRequest(context,'/api/academy/enrollments'))
  if(!response.ok) return fail()
  const school=await response.json() as NativeSchool
  if(!Array.isArray(school.teachers)||!Array.isArray(school.services)||!Array.isArray(school.rooms)) return fail()
  const rows=school.teachers.filter(t=>match(t.name,args.search)).map(t=>({id:t.id,name:t.name,instruments:t.instruments,
    availability:t.values.availability,availabilityWeeks:t.values.availabilityWeeks,availabilityOverrides:t.values.availabilityOverrides,
    // Only expose dates/times, not leave reasons or personnel notes.
    timeOff:(JSON.parse(t.values.timeOff || '[]') as Record<string,unknown>[]).map(({start,end,allDay,from,to})=>({start,end,allDay,from,to}))}))
  return {source:'native enrollment and school setup',timezone:school.timezone,coverage:{from:school.starts_on,to:school.through_date},services:school.services.map(s=>({id:s.id,name:s.values.name,formats:s.values.formats})),rooms:school.rooms,...paged(rows,args)}
}
async function enrollments(context: MembershipRequestContext,args: Arguments) {
  // Count and fetch complete scoped records before filtering or aggregating. Never
  // treat an implicit PostgREST row limit as a complete student population.
  const all=[]
  for(let offset=0;offset<10000;offset+=200) {
    const result=await supabaseAdmin.from('enrollments').select('id,student_id,instructor_person_id,service_type,instrument,plan_name,session_name,lesson_day,lesson_time,status,custom_fields,students!inner(person_id,client_status,people!inner(first_name,last_name))',{count:'exact'})
      .eq('tenant_id',context.tenantId).eq('students.tenant_id',context.tenantId).eq('students.people.tenant_id',context.tenantId).order('id').range(offset,offset+199)
    if(result.error || !result.data || result.count===null || result.count>10000) return fail()
    all.push(...result.data)
    if(all.length===result.count) break
    if(result.data.length!==200 || all.length>result.count) return fail()
  }
  const rows=all.flatMap(e=>{
    const s=Array.isArray(e.students)?e.students[0]:e.students
    const p=Array.isArray(s?.people)?s.people[0]:s?.people
    if(!s || !p) return fail()
    const name=[p.first_name,p.last_name].filter(Boolean).join(' ')
    if(isNonStudentBooking(e) || (args.current_only && !isCurrentEnrollment(e)) || (args.student_id && s.person_id!==args.student_id) || !match(e.instrument,args.program) || !match(name,args.search)) return []
    return [{id:e.id,studentId:s.person_id,studentName:name,studentStatus:s.client_status,recordedStatus:e.status,customStatus:typeof e.custom_fields?.status==='string'?e.custom_fields.status:null,
      notMarkedEnded:isCurrentEnrollment(e),teacherId:e.instructor_person_id,instrument:e.instrument,format:e.service_type,plan:e.plan_name,session:e.session_name,day:e.lesson_day,time:e.lesson_time}]
  })
  return {source:'persisted enrollment records',definition:'notMarkedEnded does not assert active tuition or current subscription; use billing_tuition for verified lifecycle.',distinctStudents:new Set(rows.map(r=>r.studentId)).size,...paged(rows,args)}
}
async function billing(context: MembershipRequestContext,name:string,args:Arguments) {
  const info=await workspace(context)
  const options={tenantId:context.tenantId,timeZone:info.timezone,period:{preset:'custom' as const,from:String(args.from),to:String(args.to)}}
  const search=typeof args.search==='string'?args.search:undefined
  const tenant=context.tenantId
  if(name==='billing_tuition'){
    const {data,error}=await supabaseAdmin.rpc('read_reporting_tuition',{p_tenant:tenant})
    if(error || !Array.isArray(data?.subscriptions) || !data.subscriptions.length) return fail()
    const raw=data.subscriptions as TuitionSourceSubscription[]
    if(raw.some(s=>s.tenantId!==tenant)) return fail()
    const selected=raw.filter(s=>!args.account_id||s.accountId===args.account_id)
    if(!selected.length) return fail()
    const report=buildTuitionReport(selected,{...options,filters:{search,instrument:String(args.instrument||''),program:String(args.program||''),instructor:String(args.instructor||'')}})
    return {source:'native tuition terms',period:report.period,summary:report.incompleteData.length?null:report.summary,knownPartialSummary:report.incompleteData.length?report.summary:undefined,incompleteData:report.incompleteData,...paged(report.rows,args)}
  }
  if(name==='billing_payments'){
    const {data,error}=await supabaseAdmin.rpc('read_reporting_payments',{p_tenant:tenant,p_as_of:null})
    if(error || !Array.isArray(data?.accounts) || !data.accounts.length) return fail()
    const raw=data.accounts as PaymentsSourceAccount[]
    if(raw.some(a=>a.tenantId!==tenant||a.source==='opus1'||a.charges.some(c=>c.source==='opus1'))) return fail()
    const selected=raw.filter(a=>!args.account_id||a.accountId===args.account_id)
    if(!selected.length) return fail()
    const report=buildPaymentsReport(selected,{...options,filters:{search,show:(args.show||'all') as PaymentsQuickFilter}})
    return {source:'native payments report',period:report.period,summary:report.incompleteData.length?null:report.summary,knownPartialSummary:report.incompleteData.length?report.summary:undefined,incompleteData:report.incompleteData,...paged(report.rows.map(r=>({accountId:r.accountId,holderName:r.holderName,totalOutstandingCents:r.totalOutstandingCents,overdueCents:r.overdueCents,hasUnknownDueDate:r.hasUnknownDueDate,balanceUnavailable:r.balanceUnavailable,openInvoices:r.openInvoices,lastSuccessfulPayment:r.lastSuccessfulPayment})),args)}
  }
  const {data,error}=await supabaseAdmin.rpc('read_reporting_income',{p_tenant:tenant,p_as_of:null})
  if(error || !Array.isArray(data?.accounts) || !data.accounts.length) return fail()
  const raw=data.accounts as IncomeSourceAccount[]
  if(raw.some(a=>a.tenantId!==tenant||a.source==='opus1'||a.charges.some(c=>c.source==='opus1'))) return fail()
  const selected=raw.filter(a=>!args.account_id||a.accountId===args.account_id)
  if(!selected.length) return fail()
  const view=(args.view||'transactions') as IncomeViewMode
  const report=buildIncomeReport(selected,{...options,filters:{search,view}})
  return {source:'native income report',period:report.period,summary:report.incompleteData.length?null:report.summary,knownPartialSummary:report.incompleteData.length?report.summary:undefined,incompleteData:report.incompleteData,...(view==='transactions'?paged(report.transactions,args):paged(report.breakdown,args))}
}
export async function runRead(context: MembershipRequestContext,name:string,args:Arguments) {
  const capability=tools.find(t=>t.name===name)
  if(!capability || !allowed(context,capability) || !validate(capability,args) || context.authSource!=='supabase' || context.membershipStatus!=='active' || !context.authUserId) return fail()
  switch(name){
    case 'school_context': { const info=await workspace(context); return {source:'saved school setup',...info} }
    case 'list_schedule': return schedule(context,args)
    case 'list_attendance': return attendance(context,args)
    case 'list_staff': return staff(context,args)
    case 'list_enrollments': return enrollments(context,args)
    case 'billing_payments': case 'billing_income': case 'billing_tuition': return billing(context,name,args)
    default: return fail()
  }
}

/* eslint-disable @typescript-eslint/no-require-imports -- Offline snapshot tests */
const test = require('node:test')
const assert = require('node:assert/strict')
const {schoolCycle,schoolTerms}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-school-cycle.ts')
const settings = JSON.stringify({version:1,enabledLevels:['level1'],materials:[],discounts:[],
  discountPolicy:{combination:'best',order:'percentage-first'}})
const service={id:'p',values:{name:'Piano',formats:'["private"]',scheduling:'["Recurring appointments"]',
  durations:'30, 60',levelIds:'["level1"]',planIds:'[]'}}
const plan={id:'m',values:{kind:'Subscription',basis:'Per scheduled lesson',cadence:'Monthly',
  first:'Full amount',price:'40',fee:'0',deposit:'0'}}
const row={account:'a',student:'s',enrollment:'e',format:'private',title:'Piano',service:null,plan:null,
  minutes:'30',level:'1',terms:false,linked:false,complete:true,lessons:[['2027-01-03',30],['2027-01-10',30]]}
const data={month:'2027-01-01',revision:3,settings,services:[service],plans:[plan],expected:1,rows:[row]}
test('forecast counts only regular lessons and holds conflicting makeup links',()=>{
  const regular={...row,excludedMakeups:1}
  const forecast=schoolCycle({...data,rows:[regular]})
  assert.equal(forecast.rows[0].excludedMakeups,1)
  assert.equal(forecast.summary.candidateSubtotalCents,8000)
  const held=schoolCycle({...data,rows:[{...regular,makeupReview:true}]})
  assert.equal(held.rows[0].reason,'Review makeup booking link')
  assert.equal(held.summary.candidates,0)
})
test('a moved lesson holds lesson pricing without blocking agreement preparation',()=>{
  const moved={...data,rows:[{...row,boundaryMove:true}]}
  assert.deepEqual(schoolTerms(moved),schoolTerms(data))
  assert.match(JSON.stringify(schoolCycle(moved)),/Review lesson moved across billing boundary/)
})
test('terms use school prices without inventing dates, relying on calendar coverage or reading historical prices',()=>{
  const prior=JSON.stringify(data)
  const result=schoolTerms(data)
  assert.deepEqual(result,schoolTerms({...data,rows:[{...row,complete:false,lessons:[],source_price:'123'}]}))
  assert.equal(result.rows[0].catalogueRate.amountCents,4000)
  assert.equal(result.rows[0].catalogueRate.firstPeriod,'Full amount')
  assert.equal(result.rows[0].anchor,null)
  assert.equal(result.rows[0].effectiveFrom,null)
  assert.equal(result.summary.amountDue,null)
  assert.equal(result.summary.needsPlanAssignment,1)
  assert.equal(result.summary.needsServiceLinks,1)
  assert.equal(result.summary.missingNativeLinks,1)
  assert.equal(JSON.stringify(data),prior)
  const weekly={...plan,values:{...plan.values,cadence:'Weekly',price:'42'}}
  const changed=schoolTerms({...data,plans:[weekly]}).rows[0]
  assert.equal(changed.catalogueRate.cadence,'Weekly')
  assert.equal(changed.catalogueRate.amountCents,4200)
})
test('preserve every roster row, holding recorded terms, unsupported formats and uncertain matches',()=>{
  const rows=[{}, {terms:true},{format:'group'},{format:'semi-private'},{minutes:null},{plan:'unknown'},
    {level:null},{service:'missing'}].map((patch,i)=>({...row,...patch,enrollment:String(i)}))
  const result=schoolTerms({...data,rows,expected:rows.length})
  assert.equal(result.summary.provisional,1)
  assert.equal(result.rows.length,rows.length)
  assert.equal(result.summary.review['Service format mismatch'],2)
  assert.ok(result.rows.slice(1).every(r=>r.status==='review' && r.reason && !r.catalogueRate))
  assert.equal(schoolTerms({...data,plans:[plan,{...plan,id:'other'}]}).summary.provisional,0)
  assert.throws(()=>schoolTerms({...data,expected:2}))
  assert.throws(()=>schoolTerms({...data,expected:2,rows:[row,row]}))
})
test('recurring class proposals and forecasts require explicit links, pricing and matching format',()=>{
  for(const [format,key] of [['group','group'],['semi-private','semi']]){
    const values={...service.values,formats:JSON.stringify([key]),planIds:'["class"]',ownPrice:"Uses the school's pricing"}
    const assigned={...row,format,service:'p',plan:'class'}
    const snapshot={...data,services:[{...service,values}],rows:[assigned],plans:[plan,{id:'class',values:{...plan.values,price:'24'}}]}
    const result=schoolTerms(snapshot).rows[0]
    assert.equal(result.catalogueRate.amountCents,2400)
    assert.equal(result.assumedSchoolRate,false)
    assert.equal(schoolCycle(snapshot).summary.candidateSubtotalCents,4800)
    for(const patch of [{service:null},{plan:null},{plan:'m'},{terms:true},{minutes:null},{level:null},
      {complete:false},{lessons:[]},{lessons:[['2027-02-01',30]]},{lessons:[row.lessons[0],row.lessons[0]]}])
      assert.equal(schoolCycle({...snapshot,rows:[{...assigned,...patch}]}).summary.candidates,0)
    for(const patch of [{service:null},{plan:null},{plan:'m'},{terms:true},{minutes:null},{level:null},{format:'private'},{format:'semi'}])
      assert.equal(schoolTerms({...snapshot,rows:[{...assigned,...patch}]}).summary.provisional,0)
    for(const patch of [{planIds:'[]'},{ownPrice:undefined},{scheduling:'["Scheduled class series"]'},{formats:'["private"]'}])
      assert.equal(schoolTerms({...snapshot,services:[{...service,values:{...values,...patch}}]}).summary.provisional,0)
  }
})
test('January class scenarios use each school plan per participant and leave balances unknown',()=>{
  const classes=[['Band','group','35'],['Little Rockers','group','25'],['Tiny Keys','group','35'],['Semi-private','semi','35']]
  const services=classes.map(([name,key])=>({id:name,values:{...service.values,name,formats:JSON.stringify([key]),
    planIds:JSON.stringify([name]),ownPrice:"Uses the school's pricing"}}))
  const plans=classes.map(([id,,price])=>({id,values:{...plan.values,price}}))
  const rows=classes.flatMap(([id,key])=>['a','b'].map(student=>({...row,student,enrollment:id+student,
    title:id,service:id,plan:id,format:key==='semi'?'semi-private':key})))
  const snapshot={...data,services,plans,rows,expected:8}
  const result=schoolCycle(snapshot)
  assert.deepEqual(result.rows.map(r=>r.scenarioCents),[7000,7000,5000,5000,7000,7000,7000,7000])
  assert.equal(result.summary.amountDue,null)
  assert.equal(result.summary.candidateSubtotalCents,52000)
  const other=plans.map(p=>({...p,values:{...p.values,price:'12'}}))
  assert.equal(schoolCycle({...snapshot,plans:other}).summary.candidateSubtotalCents,19200)
  assert.deepEqual(schoolCycle(snapshot),result)
})
test('school cycle proposes links only in memory and never converts projected tuition into a balance',()=>{
  const original=JSON.stringify(data)
  const r=schoolCycle(data)
  assert.equal(r.rows[0].service,'p')
  assert.equal(r.rows[0].plan,'m')
  assert.equal(r.summary.needsServiceLinks,1)
  assert.equal(r.summary.assumedSchoolRates,1)
  assert.equal(r.summary.candidateSubtotalCents,8000)
  assert.equal(r.summary.amountDue,null)
  assert.deepEqual(r,schoolCycle(data))
  assert.equal(JSON.stringify(data),original)
})
test('isolate unresolved students and preserve the selected plan and school pricing',()=>{
  const other={id:'other',values:{...plan.values,price:'25'}}
  const rows=[{...row,plan:'other'}, {...row,enrollment:'f',student:'s2',account:'b'}]
  const r=schoolCycle({...data,plans:[plan,other],rows,expected:2})
  assert.equal(r.summary.candidateSubtotalCents,5000)
  assert.equal(r.rows[1].status,'review')
  assert.equal(r.summary.amountDue,null)
})
test('hold mixed or incomplete lessons, mismatched identities, unconfigured levels and recorded terms',()=>{
  for(const changes of [{complete:false},{format:'group'},{account:null},{plan:'unknown'},{service:'unknown'},
    {level:'4'},{terms:true},{lessons:[]},{lessons:[['2027-01-03',60]]},{lessons:[['2027-02-01',30]]},
    {lessons:[row.lessons[0],row.lessons[0]]}]){
    const r=schoolCycle({...data,rows:[{...row,...changes}]})
    assert.equal(r.summary.candidates,0)
    assert.equal(r.rows[0].status,'review')
  }
})
test('reject truncated, duplicated and cross-account snapshots',()=>{
  assert.throws(()=>schoolCycle({...data,expected:2}))
  assert.throws(()=>schoolCycle({...data,expected:2,rows:[row,row]}))
  assert.throws(()=>schoolCycle({...data,expected:2,rows:[row,{...row,enrollment:'f',account:'b'}]}))
})

const rule=(field,amount='10',unit='%')=>({id:field,name:field,match:'all',amount,unit,
  conditions:[{id:'condition',field,comparison:'gte',value:'2'}]})
const both=[rule('familyStudents'),rule('activeEnrollments')]
test('school-scoped additional tuition and teacher self only, with no stacking or guessed eligibility',()=>{
  const scoped=(tuitionScope,amount)=>({...rule('status',amount),id:tuitionScope,tuitionScope,
    conditions:[{id:'active',field:'status',comparison:'eq',value:'active'}]})
  const discounts=[scoped('additional','10'),scoped('teacher','50')]
  const rows=[{...row,teacher:false},{...row,teacher:false,enrollment:'second',lessons:row.lessons.slice(1)},
    {...row,student:'parent',teacher:true,enrollment:'teacher',lessons:row.lessons.slice(1)},
    {...row,student:'other',teacher:false,enrollment:'other',account:'b'}]
  const run=(items,rules=discounts)=>schoolCycle({...data,rows:items,expected:items.length,
    settings:JSON.stringify({...JSON.parse(settings),discounts:rules})}).rows.map(r=>r.netCents)
  assert.deepEqual(run(rows),[8000,3600,2000,8000])
  assert.deepEqual(run([...rows].reverse()),[8000,2000,3600,8000])
  assert.deepEqual(run(rows.slice(0,2)),[8000,3600])
  assert.deepEqual(run(rows,[]),[8000,4000,4000,8000])
  assert.deepEqual(run([{...rows[0],teacher:null}]),[undefined])
  assert.deepEqual(run([rows[0],{...rows[1],complete:false}]),[undefined,undefined])
  assert.throws(()=>run(rows,[scoped('invalid','10')]))
})
function price(discounts,combination='best',order='percentage-first',extra={}) {
  const rows=[row,{...row,enrollment:'second',format:'group'},
    {...row,enrollment:'sibling',student:'s2'}, {...row,enrollment:'other',student:'s3',account:'b'}]
  return schoolCycle({...data,expected:4,rows,settings:JSON.stringify({...JSON.parse(settings),
    discounts,discountPolicy:{combination,order}}),...extra})
}
test('school chooses best or sequential discounts with no policy bleed across accounts or runs',()=>{
  const best=price(both),combined=price(both,'combine')
  assert.equal(best.rows[0].netCents,7200)
  assert.equal(best.rows[0].applied.length,1)
  assert.equal(combined.rows[0].netCents,6480)
  assert.equal(combined.rows[2].netCents,7200)
  assert.equal(combined.rows[3].netCents,8000)
  assert.equal(combined.summary.candidateNetCents,21680)
  assert.equal(combined.summary.discountCents,2320)
  assert.equal(price([]).summary.discountCents,0)
  assert.equal(price([both[0]],'best','percentage-first',{rows:[row,{...row,enrollment:'other'}],expected:2}).summary.discountCents,0)
})
test('the biggest saving wins in best mode and the school controls fixed and percentage order',()=>{
  const mixed=[rule('familyStudents','10','$'),both[1]]
  assert.equal(price(mixed).rows[0].netCents,7000)
  assert.equal(price(mixed,'combine').rows[0].netCents,6200)
  assert.equal(price(mixed,'combine','fixed-first').rows[0].netCents,6300)
  assert.equal(price([rule('familyStudents','100','$')]).rows[0].netCents,0)
})
test('respect inclusive effective dates, hold unknown eligibility and reject invalid settings',()=>{
  assert.equal(price([{...both[0],endsOn:'2026-12-31'}]).summary.discountCents,0)
  assert.equal(price([{...both[0],startsOn:data.month,endsOn:data.month}]).rows[0].netCents,7200)
  assert.equal(price([rule('ageYears')]).rows[0].status,'review')
  assert.throws(()=>price(both,'unknown'))
})

const {auditAgreements}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-agreement-audit.ts')
const evidence={...row,series:1,scheduled:4,fullMonth:true,boundaryMove:false,durationMismatch:false}
const audit=rows=>auditAgreements({...data,purpose:'agreements',expected:rows.length,rows})

test('agreement audit separates schedule and price gaps and keeps siblings together',()=>{
  const sibling={...evidence,enrollment:'e2',student:'s2',series:0,scheduled:0,fullMonth:false}
  const missing={...evidence,enrollment:'e3',minutes:null}
  const result=audit([evidence,sibling,missing,{...evidence,enrollment:'e4',student:'s3',account:'b'}])
  assert.deepEqual({...result.summary.accountReview},{scheduleAndPricing:1,scheduleOnly:0,pricingOnly:0,checkAgreement:1})
  assert.deepEqual({...result.summary.subscriptionReview},{scheduleAndPricing:0,scheduleOnly:1,pricingOnly:1,checkAgreement:2})
  assert.equal(result.summary.missingPlanAssignments,4)
  assert.equal(result.summary.recordedAgreements,0)
  assert.equal(result.summary.amountDue,null)
  assert.equal(result.rows[0].proposal.anchor,null)
  assert.equal(result.rows[0].proposal.effectiveFrom,null)
  assert.throws(()=>schoolCycle({...data,purpose:'agreements'}),/cannot be used for billing/)
})

test('recorded agreements stay intact and incomplete evidence never produces new terms',()=>{
  const result=audit([{...evidence,terms:true,plan:'m',linked:true}])
  assert.equal(result.summary.recordedAgreements,1)
  assert.equal(result.summary.provisionalRates,0)
  assert.equal(result.summary.missingPlanAssignments,0)
  for(const change of [{series:2},{scheduled:0},{fullMonth:false},{durationMismatch:true},{boundaryMove:true}])
    assert.equal(audit([{...evidence,...change}]).rows[0].queue,'scheduleOnly')
  assert.throws(()=>audit([{...evidence,series:null}]),/Incomplete agreement evidence/)
  assert.throws(()=>audit([evidence,evidence]),/incomplete school snapshot/)
})

const {draftAgreements,reviewInitialPeriods}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-agreement-drafts.ts')
const record=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0')
const member={...evidence,account:record(2),student:record(3),enrollment:record(4)}
const snapshot={...data,purpose:'agreements',tenant:record(1),rows:[member]}
const first=draftAgreements(snapshot).rows[0].draft
const decision={...first,continuing:true,rateCents:4000,anchor:'2026-10-31',startsOn:'2027-01-05',
  issueDate:'2026-12-29',issueEvidence:'Issue record',evidence:'Subscription record'}

test('drafts propose terms without assuming a charge, continuation or issue date',()=>{
  assert.equal(first.catalogueCents,4000)
  for(const field of ['rateCents','continuing','anchor','startsOn','issueDate','evidence','issueEvidence'])
    assert.equal(first[field],null)
  const sibling={...member,student:record(5),enrollment:record(6),series:0,scheduled:0,fullMonth:false}
  const other={...member,account:record(7),student:record(8),enrollment:record(9)}
  const result=draftAgreements({...snapshot,expected:3,rows:[member,sibling,other]})
  assert.equal(result.summary.drafts,2)
  assert.equal(result.summary.draftsOnIncompleteAccounts,1)
  assert.equal(result.rows[0].accountNeedsReview,true)
  assert.equal(result.rows[1].draft,null)
  assert.equal(result.rows[2].accountNeedsReview,false)
  assert.equal(draftAgreements({...snapshot,rows:[{...member,terms:true}]}).rows[0].status,'existing')
})

test('review preserves the original monthly anchor, separate issue evidence and verified individual price',()=>{
  const [result]=reviewInitialPeriods(snapshot,[{...decision,rateCents:3500,overrideEvidence:'Individual terms'}])
  assert.equal(result.cycle,2)
  assert.equal(result.serviceStart,'2027-01-05')
  assert.equal(result.endExclusive,'2027-01-31')
  assert.equal(result.rateCents,3500)
  assert.equal(result.issueDate,'2026-12-29')
  assert.equal(result.amountDue,null)
  assert.equal(reviewInitialPeriods(snapshot,[{...decision,startsOn:'2027-01-31'}])[0].endExclusive,'2027-02-28')
})

test('review rejects stale or cross-school decisions, anonymous rows and undocumented terms',()=>{
  for(const change of [{revision:0},{account:record(7)},{tenant:record(7)},{student:record(7)},{enrollment:record(7)},
    {plan:'other'},{minutes:60},{catalogueCents:3000},{continuing:false},{evidence:''},{issueEvidence:null},
    {issueDate:'2027-02-30'},{startsOn:'2026-12-01'},{anchor:'2027-01-06'},{rateCents:3000},{rateCents:null}])
    assert.throws(()=>reviewInitialPeriods(snapshot,[{...decision,...change}]))
  assert.throws(()=>reviewInitialPeriods(snapshot,[decision,decision]))
  assert.throws(()=>reviewInitialPeriods({...snapshot,tenant:null},[decision]))
  assert.throws(()=>reviewInitialPeriods({...snapshot,rows:[{...member,terms:true}]},[decision]))
})

const {rehearseMonth}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-month-rehearsal.ts')
const checked={...row,makeupReview:false,excludedMakeups:0,boundaryMove:false,teacher:false}
const month=rows=>({...data,rows,expected:rows.length})
test('a partial household never appears in a monthly estimate even without discount rules',()=>{
  const sibling={...checked,student:'s2',enrollment:'f',complete:false}
  const separate={...checked,student:'s3',enrollment:'g',account:'b'}
  const missing={...checked,student:'s4',enrollment:'h',account:null}
  const result=rehearseMonth(month([checked,sibling,separate,missing]))
  assert.equal(result.summary.estimatedSubscriptions,1)
  assert.equal(result.summary.heldSubscriptions,3)
  assert.equal(result.summary.unassigned,1)
  assert.equal(result.groups[0].estimate,null)
  assert.equal(result.groups[0].lines[0].netCents,undefined)
  assert.equal(result.summary.estimate.netCents,8000)
  assert.equal(result.summary.amountDue,null)
  assert.equal(JSON.stringify(result),JSON.stringify(rehearseMonth(month([missing,separate,sibling,checked]))))
})
test('monthly rehearsal protects the linked makeup check and labels schedule scenarios',()=>{
  const scenario={...month([{...row,boundaryMove:false}]),purpose:'schedule-scenario'}
  assert.throws(()=>schoolCycle(scenario))
  assert.throws(()=>rehearseMonth(scenario))
  assert.throws(()=>rehearseMonth(month([row])))
  assert.throws(()=>rehearseMonth({...scenario,purpose:'agreements'},'schedule-scenario'))
  assert.throws(()=>rehearseMonth({...month([checked]),purpose:'schedule-scenario'},'schedule-scenario'))
  const plan=rehearseMonth(scenario,'schedule-scenario')
  assert.equal(plan.summary.makeupCheck,'unavailable')
  assert.equal(plan.groups[0].lines[0].excludedMakeups,null)
  const blocked=rehearseMonth(month([{...checked,makeupReview:true}]))
  assert.equal(blocked.summary.estimate,null)
  assert.equal(blocked.groups[0].lines[0].reason,'Review makeup booking link')
})
test('line explanations reconcile per-account tuition, teacher and additional discounts',()=>{
  const scoped=(tuitionScope,amount)=>({...rule('status',amount),id:tuitionScope,tuitionScope,
    conditions:[{id:'active',field:'status',comparison:'eq',value:'active'}]})
  const discounts=[scoped('additional','10'),scoped('teacher','50')]
  const second={...checked,enrollment:'f',excludedMakeups:1,lessons:row.lessons.slice(1)}
  const teacher={...second,enrollment:'g',student:'s2',teacher:true}
  const run=()=>rehearseMonth({...month([teacher,checked,second]),settings:JSON.stringify({...JSON.parse(settings),discounts})})
  const result=run()
  const [a,b,c]=result.groups[0].lines
  assert.equal(a.netCents,8000)
  assert.equal(b.excludedMakeups,1)
  assert.equal(b.discounts[0].savedCents,400)
  assert.equal(c.discounts.length,1)
  assert.equal(c.discounts[0].id,'teacher')
  assert.equal(result.groups[0].estimate.netCents,13600)
  assert.equal(result.summary.estimate.discountCents,2400)
  assert.equal(JSON.stringify(run()),JSON.stringify(result))
})

test('one instrument uses format and duration on a single plan, including tuition outlook',()=>{
  const {tuitionOutlook}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-tuition-outlook.ts')
  const formats='["private","semi"]', ownPrice="Uses the school's pricing"
  const durationPrices=JSON.stringify([{minutes:30,price:'40'},{minutes:60,price:'80'}])
  const rates=[{format:'semi',minutes:30,price:'35'},{format:'semi',minutes:60,price:'73'}]
  const read=(format,minutes,priceRows,own=false)=>{
    const prices={durationPrices,formatDurationPrices:JSON.stringify(priceRows)}
    const assigned={...row,format,minutes:String(minutes),service:'p',plan:'m',length:minutes,lessons:2}
    const services=[{...service,values:{...service.values,formats,planIds:'["m"]',
      ...(own?{ownPrice:'Has its own price',...prices}:{ownPrice})}}]
    const plans=[{...plan,values:{...plan.values,...(own?{}:prices)}}]
    const input={...data,services,plans,rows:[assigned]}
    const out=tuitionOutlook({...input,subscriptions:[assigned],tenant:'t',account:'a'},'t','a')[0]
    return [schoolTerms(input).rows[0].catalogueRate?.amountCents,out.rate]
  }
  for(const own of [false,true]){
    for(const [format,length,rate] of [['private',30,4000],['private',60,8000],['semi-private',30,3500],['semi-private',60,7300]])
      assert.deepEqual(read(format,length,rates,own),[rate,rate])
    for(const bad of [[],null,[rates[0]],rates.concat(rates[1]),[{}],[{...rates[1],price:'2.222'}],
      [{...rates[1],format:'semi-private'}]])
      assert.deepEqual(read('semi-private',60,bad,own),[undefined,undefined])
  }
})
test('two competing monthly lesson plans cannot assign a format by order or selection',()=>{
  for(const links of [['m','s'],['s','m']]){
    const services=[{...service,values:{...service.values,formats:'["private","semi"]',
      planIds:JSON.stringify(links),ownPrice:"Uses the school's pricing"}}]
    const plans=[plan,{id:'s',values:{...plan.values,price:'35'}}]
    for(const format of ['private','semi-private']) for(const id of links)
      assert.equal(schoolTerms({...data,services,plans,rows:[{...row,format,plan:id,service:'p'}]}).summary.provisional,0)
  }
})

test('reviewed native billing schedules supply issue dates only for exact coverage and scope',()=>{
  const {reviewScheduledPeriods}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-agreement-drafts.ts')
  const agreement={...decision,anchor:'2026-10-01',startsOn:'2027-01-01',issueDate:null,issueEvidence:null}
  const schedule={start:'2026-10-01',coverageMonths:1,cadenceMonths:1,advanceDays:7,paymentDays:14,mode:'manual',custom:[]}
  const entry={tenant:snapshot.tenant,account:member.account,enrollments:[member.enrollment],month:data.month,
    revision:data.revision,evidence:'Approved account schedule',schedule}
  const review=(entries,changes={})=>reviewScheduledPeriods(snapshot,[{...agreement,...changes}],entries)
  const [period]=review([entry])
  assert.equal(period.issueDate,'2026-12-25')
  assert.equal(period.serviceStart,'2027-01-01')
  assert.equal(period.endExclusive,'2027-02-01')
  assert.equal(period.amountDue,null)
  assert.equal(review([{...entry,schedule:{...schedule,advanceDays:0}}])[0].issueDate,'2027-01-01')
  for(const changes of [{tenant:record(6)},{account:record(7)},{enrollments:[record(8)]},{revision:2},
    {month:'2026-12-01'},{evidence:''},{schedule:{...schedule,occurrences:3}},
    {schedule:{...schedule,coverageMonths:2,cadenceMonths:2,start:'2027-01-01'}}])
    assert.throws(()=>review([{...entry,...changes}]))
  for(const changes of [{issueDate:'2027-01-02'},{anchor:'2026-10-05'},{startsOn:'2027-01-03'}])
    assert.throws(()=>review([entry],changes))
  assert.throws(()=>review([]))
  assert.throws(()=>review([entry,entry]))
})

test('a confirmed school period applies only to complete estimates and never proves continuation',()=>{
  const continuingPeriod={revision:3,start:'2027-01-01',endExclusive:'2027-02-01',issueDate:'2027-01-01',evidence:'Owner decision'}
  const input={...month([checked,{...checked,student:'b',account:'b',enrollment:'b',level:null}]),continuingPeriod}
  const result=rehearseMonth(input)
  assert.equal(result.summary.continuingPeriod.continuationVerified,false)
  assert.equal(result.summary.amountDue,null)
  assert.equal(result.groups.find(r=>r.account==='a').proposedIssueDate,'2027-01-01')
  assert.equal(result.groups.find(r=>r.account==='b').proposedIssueDate,undefined)
  for(const patch of [{revision:4},{start:'2027-01-02'},{endExclusive:'2027-01-31'},{issueDate:'2027-02-29'},{evidence:''}])
    assert.throws(()=>rehearseMonth({...input,continuingPeriod:{...continuingPeriod,...patch}}))
})

const {prepareAssignments,prepareScheduledAssignments}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-agreement-drafts.ts')
const linkedService={...service,values:{...service.values,planIds:'["m"]',ownPrice:"Uses the school's pricing",
  formats:'["private","semi"]'}}
const duo={...member,enrollment:record(6),student:record(5),format:'semi-private',service:'p',plan:'m'}
const assignedSchool={...snapshot,expected:2,rows:[duo,member],services:[linkedService],
  plans:[{...plan,values:{...plan.values,formatDurationPrices:'[{"format":"semi","minutes":30,"price":"35"}]'}}]}
const choices=draftAgreements(assignedSchool).rows.map(({draft})=>({...draft,continuing:true,evidence:'Signed',
  startsOn:data.month,anchor:'2026-12-01',rateCents:draft.catalogueCents,issueDate:data.month,issueEvidence:'Confirmed'}))

test('prepare exactly one account, preserve individual prices and omit actor or payment fields',()=>{
  const selected=[choices[0],{...choices[1],rateCents:3600,overrideEvidence:'Signed price',actor:'fake',card:'fake'}]
  const prepare=rows=>prepareAssignments(assignedSchool,member.account,rows)
  const result=prepare(selected)
  assert.deepEqual(prepare([...selected].reverse()),result)
  assert.equal(result.summary.amountDue,null)
  const [solo,shared]=result.assignments
  assert.equal(solo.agreement.rateCents,3600)
  assert.equal(solo.agreement.catalogueCents,4000)
  assert.equal(solo.agreement.format,undefined)
  assert.equal(shared.agreement.format,'semi-private')
  assert.equal(shared.agreement.rateCents,3500)
  assert.equal(shared.cycle,1)
  assert.doesNotMatch(JSON.stringify(result),/fake/)
  for(const bad of [[choices[0]],[choices[0],choices[0]],[choices[0],{...choices[1],account:record(9)}]])
    assert.throws(()=>prepare(bad))
  assert.throws(()=>prepareAssignments(snapshot,member.account,[decision]),/link the plan/)
  const existing=prepareAssignments({...assignedSchool,rows:[{...duo,terms:true},member]},member.account,[choices[1]])
  assert.equal(existing.summary.existing,1)
  assert.equal(existing.assignments.length,1)
})
test('scheduled account assignments keep the correct period when input order differs',()=>{
  const rows=choices.map(c=>({...c,issueDate:null,issueEvidence:null}))
  const entries=rows.map((d,i)=>({tenant:d.tenant,account:d.account,month:data.month,revision:3,evidence:'Reviewed',
    enrollments:[d.enrollment],schedule:{start:data.month,coverageMonths:1,cadenceMonths:1,advanceDays:i,
      paymentDays:10,mode:'manual',custom:[]}}))
  const prepare=()=>prepareScheduledAssignments(member.account,assignedSchool,rows,entries)
  assert.deepEqual(Array.from(prepare().assignments,a=>a.issueDate),['2026-12-31','2027-01-01'])
  entries[0].schedule.coverageMonths=2
  assert.throws(prepare,/service end/)
})

test('missing schedules flag possible repeats only for the same student, format and service',()=>{
  const {scheduleGaps}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-agreement-audit.ts')
  const gap={...member,series:0,scheduled:0,fullMonth:false,scheduleGap:{hasSlot:false,directLink:false,
    rosterLink:false,identityConflict:false,sameNameOnAccount:true,studentStatus:'member'}}
  const peers=[{}, {student:record(11)}, {title:'Guitar'}, {format:'group'},
    {account:record(12),student:record(13)}].map((p,i)=>({...member,enrollment:record(20+i),...p}))
  const input={...snapshot,rows:[gap,...peers],expected:6}
  const result=scheduleGaps(input)
  assert.equal(result.summary.otherSubscriptionsOnAffectedAccounts,4)
  assert.equal(result.summary.missingSchedules,1)
  assert.equal(result.summary.amountDue,null)
  assert.equal(result.rows[0].related.length,1)
  assert.equal(result.rows[0].related[0].enrollment,peers[0].enrollment)
  assert.equal(draftAgreements(input).rows[0].draft,null)
  assert.throws(()=>scheduleGaps({...snapshot,rows:[{...gap,scheduleGap:undefined}]}),/Refresh/)
})

test('a cancelled subscription with calendar slots cannot add tuition or qualify siblings for a discount',()=>{
  const ended={...checked,student:'former',enrollment:'former',endsOn:'2026-12-31'}
  const run=rows=>rehearseMonth({...month(rows),settings:JSON.stringify({...JSON.parse(settings),discounts:both})})
  for(const student of [checked.student,'former']){
    const result=run([{...ended,student},checked])
    assert.equal(result.summary.estimate.netCents,8000)
    assert.equal(result.summary.endedSubscriptions,1)
    assert.equal(result.summary.heldSubscriptions,0)
    assert.equal(result.ended[0].enrollment,'former')
    assert.equal(result.groups[0].lines.length,1)
  }
  assert.equal(run([ended]).summary.estimate,null)
  assert.equal(run([ended]).groups.length,0)
})
test('inclusive last day and uncertain final periods in both rehearsals',()=>{
  for(const endsOn of ['2027-01-01','2027-01-15','2027-02-30','2026-12-31T23:00:00Z','']){
    const result=rehearseMonth(month([checked,{...checked,enrollment:'f',endsOn}]))
    assert.equal(result.summary.heldSubscriptions,2)
    assert.equal(result.summary.estimate,null)
  }
  assert.equal(rehearseMonth(month([{...checked,endsOn:'2027-01-31'}])).summary.estimate.netCents,8000)
  const scenario={...month([{...row,boundaryMove:false,endsOn:'2026-12-31'}]),purpose:'schedule-scenario'}
  assert.equal(rehearseMonth(scenario,'schedule-scenario').summary.estimatedSubscriptions,0)
})
test('a stale continuation decision fails while the continuing sibling can still be assigned',()=>{
  const input={...assignedSchool,rows:[{...duo,endsOn:'2026-12-31'},member]}
  assert.throws(()=>reviewInitialPeriods(input,choices))
  assert.equal(prepareAssignments(input,member.account,[choices[1]]).assignments.length,1)
  assert.equal(draftAgreements(input).rows[1].accountNeedsReview,false)
  const partial={...input,rows:[{...duo,endsOn:'2027-01-15'},member]}
  assert.throws(()=>prepareAssignments(partial,member.account,choices))
  assert.throws(()=>prepareAssignments(partial,member.account,[choices[1]]))
})
test('school terms and tuition outlook reject unavailable format and length pairs',()=>{
  const {tuitionOutlook}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-tuition-outlook.ts')
  const services=[{...service,values:{...service.values,formats:'["private","semi"]',durations:'30, 60',planIds:'["m"]',
    ownPrice:'Has its own price',offeredPairs:JSON.stringify([{format:'private',minutes:30},{format:'semi',minutes:60}]),
    formatDurationPrices:JSON.stringify([{format:'private',minutes:30,price:'40'},{format:'semi',minutes:60,price:'70'}])}}]
  const rows=[
    {...row,service:'p',plan:'m',format:'private',minutes:'30'},
    {...row,service:'p',plan:'m',format:'private',minutes:'60',enrollment:'b'},
    {...row,service:'p',plan:'m',format:'semi-private',minutes:'60',enrollment:'c'},
    {...row,service:'p',plan:'m',format:'semi-private',minutes:'30',enrollment:'d'},
  ]
  const snapshot={...data,services,rows,expected:4}
  const terms=schoolTerms(snapshot)
  assert.deepEqual(terms.rows.map(r=>r.status),['provisional','review','provisional','review'])
  assert.deepEqual(terms.rows.map(r=>r.catalogueRate?.amountCents),[4000,undefined,7000,undefined])
  const outlook=tuitionOutlook({...snapshot,tenant:'t',account:'a',subscriptions:rows.map(r=>({
    student:r.student,enrollment:r.enrollment,title:'Piano',format:r.format,planName:'Ongoing',
    service:'p',plan:'m',minutes:r.minutes,lessons:2,length:Number(r.minutes),complete:true,terms:null,
  }))},'t','a')
  assert.deepEqual(outlook.map(r=>r.rate),[4000,undefined,7000,undefined])
})

test('the rehearsal distinguishes account pricing gaps from the student’s own teacher status',()=>{
  const scoped=tuitionScope=>({id:tuitionScope,name:tuitionScope,match:'all',amount:'10',unit:'%',tuitionScope,
    conditions:[{id:'active',field:'status',comparison:'eq',value:'active'}]})
  const run=(rows,discounts)=>rehearseMonth({...month(rows),settings:JSON.stringify({...JSON.parse(settings),discounts})})
  const additional=scoped('additional'),teacher=scoped('teacher')
  const missing={...checked,enrollment:'other',complete:false}
  const unknown={...checked,teacher:null}
  const result=run([checked,missing,{...unknown,student:'b',account:'b',enrollment:'z'}],[additional,teacher])
  assert.equal(result.groups[0].lines[0].reason,'Review other subscriptions before ranking tuition')
  assert.equal(result.groups[1].lines[0].reason,'Verify active teacher status for this student')
  assert.equal(result.summary.estimate,null)
  assert.equal(run([unknown,missing],[additional,teacher]).groups[0].lines[0].reason,'Check teacher status and other subscriptions')
  assert.equal(run([unknown,missing],[additional,{...teacher,endsOn:'2026-12-31'}]).groups[0].lines[0].reason,
    'Review other subscriptions before ranking tuition')
})

const {reviewMonthlyBatch}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-agreement-batch.ts')
const extraMember={...member,enrollment:record(20),student:record(21),account:record(22)}
const batchSchool={...assignedSchool,expected:3,rows:[duo,member,extraMember]}
const batchDecisions=draftAgreements(batchSchool).rows.map(({draft})=>({...draft,
  anchor:'2026-10-01',continuing:true,evidence:'Verified signed terms',rateCents:draft.catalogueCents}))
const monthlyReview={tenant:snapshot.tenant,month:data.month,revision:3,issueDate:'2026-12-28',issueEvidence:'School schedule'}
const batch=(decisions,school=batchSchool,patch={})=>reviewMonthlyBatch(school,{...monthlyReview,decisions,...patch})
test('monthly batch preserves individual anchors and prices, with no implied continuation',()=>{
  const empty=batch([])
  assert.equal(empty.summary.heldAccounts,2)
  assert.equal(empty.summary.preparedSubscriptions,0)
  const [a,b,c]=batchDecisions
  const result=batch([c,{...b,rateCents:3600,overrideEvidence:'Signed exception'},a])
  assert.equal(result.summary.preparedSubscriptions,3)
  const line=result.prepared[0].assignments[0]
  assert.equal(line.cycle,3)
  assert.equal(line.agreement.anchor,'2026-10-01')
  assert.equal(line.agreement.startsOn,data.month)
  assert.equal(line.issueDate,monthlyReview.issueDate)
  assert.equal(line.endExclusive,'2027-02-01')
  assert.equal(line.agreement.rateCents,3600)
  assert.equal(result.summary.amountDue,null)
})
test('one missing or exceptional agreement holds the whole account and leaves unrelated accounts independent',()=>{
  const [a,b,c]=batchDecisions
  for(const patch of [null,{anchor:null},{anchor:'2026-12-15'},{continuing:false},{evidence:' '},{rateCents:2700}]){
    const result=batch(patch?[{...a,...patch},b,c]:[b,c])
    assert.equal(result.summary.heldAccounts,1)
    assert.equal(result.summary.waitingForAccount,1)
    assert.equal(result.prepared.length,1)
    assert.equal(result.prepared[0].summary.account,c.account)
  }
})
test('monthly review rejects stale scope, duplicate decisions and mixed issue instructions',()=>{
  const [a]=batchDecisions
  for(const patch of [{revision:7},{tenant:record(33)},{issueEvidence:''},{issueDate:'2027-02-30'}])
    assert.throws(()=>batch([],batchSchool,patch))
  for(const patch of [{account:record(22)},{catalogueCents:100},{issueDate:'2027-01-01'},{student:record(50)}])
    assert.throws(()=>batch([{...a,...patch}]))
  assert.throws(()=>batch([a,a]))
  const changed={...batchSchool,rows:[{...duo,endsOn:'2026-12-31'},{...member,terms:true},extraMember]}
  assert.throws(()=>batch(batchDecisions,changed))
  const result=batch([batchDecisions[2]],changed)
  assert.equal(result.summary.ended,1)
  assert.equal(result.summary.existing,1)
  assert.equal(result.summary.preparedSubscriptions,1)
})

const schoolStart={tenant:snapshot.tenant,revision:3,date:data.month,evidence:'Owner approved new cycle'}
const starting=batchDecisions.map(d=>({...d,anchor:null,useSchoolStart:true}))
test('a school start creates cycle zero only for selected continuing agreements and preserves overrides',()=>{
  const result=batch([{...starting[0],rateCents:3200,overrideEvidence:'Signed exception'},starting[1],batchDecisions[2]],
    batchSchool,{schoolStart})
  assert.equal(result.summary.preparedSubscriptions,3)
  const [standard,exception]=result.prepared[0].assignments
  assert.equal(standard.cycle,0)
  assert.equal(standard.agreement.anchor,'2027-01-01')
  assert.equal(standard.issueDate,'2026-12-28')
  assert.equal(standard.endExclusive,'2027-02-01')
  assert.equal(exception.agreement.rateCents,3200)
  assert.equal(exception.agreement.overrideEvidence,'Signed exception')
  assert.match(exception.agreement.evidence,/Verified signed terms/)
  assert.match(exception.agreement.evidence,/Owner approved new cycle/)
  assert.equal(result.prepared[1].assignments[0].cycle,3)
  assert.equal(result.prepared[1].assignments[0].agreement.anchor,'2026-10-01')
})
test('school cycle approval cannot confirm continuation, fill prices or replace a known anchor',()=>{
  const [a,b,c]=starting
  for(const patch of [{evidence:' '},{continuing:null},{rateCents:null},{useSchoolStart:false},{rateCents:3000}]){
    const result=batch([{...a,...patch},b,c],batchSchool,{schoolStart})
    assert.equal(result.summary.preparedSubscriptions,1)
    assert.equal(result.summary.waitingForAccount,1)
  }
  assert.equal(batch([],batchSchool,{schoolStart}).summary.preparedSubscriptions,0)
  assert.throws(()=>batch(starting),/school cycle start/)
  assert.throws(()=>batch([{...a,anchor:'2026-10-01'}],batchSchool,{schoolStart}),/conflicting/)
  for(const patch of [{tenant:record(99)},{date:'2026-12-01'},{revision:4},{evidence:''}])
    assert.throws(()=>batch(starting,batchSchool,{schoolStart:{...schoolStart,...patch}}),/school cycle start/)
})

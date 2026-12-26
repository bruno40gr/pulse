/* eslint-disable @typescript-eslint/no-require-imports -- Test the actual route with an isolated membership and RPC. */
const {test} = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function load(file, deps = {}, writesEnabled = true, env = {}) {
  const exports = {}
  const source = fs.readFileSync(path.join(__dirname, '../..', file + '.ts'), 'utf8')
  const {outputText} = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS}})
  vm.runInNewContext(outputText, {exports, URL, Response, process: { env: { CONTACT_BILLING_WRITES_ENABLED: writesEnabled ? '1' : '0', ...env } }, require: key => deps[key]})
  return exports
}
const billing = load('lib/contact-billing')
test('cash allocation preview matches earliest-due order and excludes drafts, unknown and settled balances', () => {
  const base = { description: 'Tuition', student: null, cents: 10000, credit: 0, paid: 0, draft: false }
  const charges = [
    { ...base, id: 'later', due: '2026-12-20' },
    { ...base, id: 'draft', due: '2026-11-01', draft: true, balance: { verified: true, cents: 10000 } },
    { ...base, id: 'unknown', due: '2026-10-01', source: 'opus1' },
    { ...base, id: 'earlier', due: '2026-12-01', paid: 5000 },
    { ...base, id: 'settled', due: '2026-09-01', paid: 10000 },
  ]
  const allocation = billing.cashAllocations(charges, 8000)
  assert.equal(JSON.stringify(allocation.map(item => [item.charge.id, item.cents, item.remaining])), JSON.stringify([['earlier', 5000, 0], ['later', 3000, 7000]]))
  assert.equal(charges[3].paid, 5000)
  for (const amount of [0, -1, NaN, 1.5]) assert.equal(billing.cashAllocations(charges, amount).length, 0)
})
const id = '00000000-0000-4000-8000-000000000001'
const charge = {kind:'create', id, description:'Book', cents:2400, credit:400, draft:false, student:null, due:'2026-12-16',paid:0}
test('balances exclude drafts, credits, payments and amounts due today from overdue', () => {
  const result = billing.totals([charge, {...charge, draft:true}, {...charge,paid:500,due:'2026-12-15'}], '2026-12-16')
  assert.equal(result.outstanding,3500)
  assert.equal(result.overdue,1500)
  assert.equal(billing.cents('4.01'),401)
  for (const input of ['-1','0.001','1e2','']) assert.ok(Number.isNaN(billing.cents(input)))
})
function setup(roleKey, error, review = false, writesEnabled = true, env = {}, data = {charges:[]}, school, staff = {}) {
  const calls = []
  const route = load('app/api/contacts/billing/route', {
    '@/lib/tenant-request': {authorizeTenantRequest: async (_, opts) => {
      assert.equal(opts.permission, 'billing.read')
      assert.equal(opts.allowDemo,false)
      return {ok:true,tenantId:staff.tenant ?? 'school',context:{roleKey,membershipId:'staff',authSource:'supabase',permissions:new Set(staff.permissions ?? ['contacts.read'])}}
    }},
    '@/lib/supabase/admin': {supabaseAdmin:{from:staff.from,rpc:async (name,args)=>{
      calls.push(args)
      if (name === 'read_contact_tuition_outlook') return staff.outlook ?? {data:null}
      if (name === 'preview_contact_reconciliation') return staff.reconciliation ?? { data: null }
      if (name === 'review_contact_migration') return staff.migration ?? { data: null }
      if (school && name === 'operational_onboarding_gateway') return school
      if(env.OPUS_BILLING_READ_TENANT) assert.equal(name,'read_opus_billing')
      return {error,data}
    }}},
    '@/lib/contact-subscription-rate':rateModule,
    '@/lib/contact-invoice-services':rateHarness.load('lib/contact-invoice-services.ts'),
    '@/lib/contact-tuition-outlook':outlookModule,
    '@/lib/contact-billing-source':load('lib/contact-billing-source'),
    '@/lib/permissions':load('lib/permissions'),
    '@/lib/band-creation-draft':load('lib/band-creation-draft'),
    '@/lib/contact-billing':billing,
    '@/lib/account-data-review':{accountDataReviewEnabled:()=>review},
  }, writesEnabled, env)
  const url = 'https://school.test/api/contacts/billing?account='+id
  return {calls, get:(suffix='')=>route.GET(new Request(url+suffix)),post:(body,origin='https://school.test')=>route.POST(new Request(url,{
    method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body),
  }))}
}
const rateHarness = require('./synthetic-harness.cjs').createHarness()
const rateModule = rateHarness.load('lib/contact-subscription-rate.ts')
const outlookModule = rateHarness.load('lib/contact-tuition-outlook.ts')
const student = id.slice(0,-1)+'2', enrollment = id.slice(0,-1)+'3'
const lookup = `&tenant=school&subscriptionRate=1&student=${student}&enrollment=${enrollment}&service=piano&level=level1&minutes=30&plan=monthly`
function rateApi({ role='owner', env, scope, service, plan, levels=['level1'], duplicate, revision=7, review=false, teachers=[], staff } = {}) {
  const asOf = '2026-12-19'
  const settings = { version:1, enabledLevels:levels, materials:[], discounts:[], discountPolicy:{ combination:'best', order:'percentage-first' } }
  const saved = {
    teachers,
    school:[{id:'school',values:{catalogueSettings:JSON.stringify(settings)}}],
    services:[{id:'piano',values:{name:'Piano',formats:'["private"]',scheduling:'["Recurring appointments"]',
      durations:'30, 60',levelIds:'["level1"]',planIds:'["monthly"]',ownPrice:"Uses the school's pricing",...service}}],
    plans:[{id:'monthly',values:{kind:'Subscription',basis:'Per scheduled lesson',cadence:'Monthly',first:'Full amount',price:'50.25',fee:'0',deposit:'0',...plan}}],
  }
  if (duplicate) saved[duplicate].push(saved[duplicate][0])
  return setup(role,null,review,false,{OPUS_BILLING_READ_TENANT:'school',OPUS_BILLING_READ_AS_OF:asOf,
    CONTACT_SUBSCRIPTION_RATES_ENABLED:'1',ENABLE_CONNECTED_SCHOOL_ONBOARDING:'true',...env}, {
    tenant:'school',account:id,asOf,name:'Kim',students:[],transactions:[],invoiceCount:1,transactionCount:0,expectedBalance:0,
    invoices:[{id:'a',reference:'a',student:null,payerId:'payer',status:'Closed',due:asOf,totalCents:0,recordedPaidCents:0,remainingCents:0}],
    reviewedPlans:[{student,enrollment,payerName:'Sam Kim',priceCents:20000}],...scope,
  },{data:{revision,setup:saved},error:null},staff)
}

function nativeRates({tenant='school',permissions=['contacts.read','subscriptions.read'],row={},error=null,env,migration,reconciliation,...config}={}) {
  const reads=[]
  const record={tenant_id:tenant,id:enrollment,student_id:student,'students.tenant_id':tenant,'students.account_id':id,
    'students.id':student,status:'active',service_type:'private',plan_name:'Ongoing subscription',
    'custom_fields->>origin':'native_enrollment_v1',...row}
  const staff={tenant,permissions,migration,reconciliation,from(table){
    const filters={}
    reads.push(table)
    return {select(){return this},eq(key,value){filters[key]=value;return this},async maybeSingle(){
      const match=Object.entries(filters).every(([key,value])=>record[key]===value)
      return {data:match?{id:record.id}:null,error}
    }}
  }}
  return {...rateApi({...config,staff,env:{OPUS_BILLING_READ_TENANT:'',OPUS_BILLING_READ_AS_OF:'',...env}}),reads}
}

const estimate = lookup.replace('Rate=1','Rate=estimate')+'&cycleStart=2028-02-01&serviceStart=2028-02-04&revision=7'
test('tuition estimates use saved cadence, price basis and first-period rule without issuing invoices',async()=>{
  const fixed = {basis:'Fixed amount',price:'145.01'}
  const daily = {...fixed,first:'Prorate by calendar days'}
  const counts = '&totalLessons=4&remainingLessons=2'
  for(const [plan,extra,end,tuitionCents] of [
    [fixed,'','2028-03-01',14501], [daily,'','2028-03-01',13001],
    [{...daily,cadence:'Weekly'},'','2028-02-08',8286],
    [{...daily,cadence:'Every two weeks'},'','2028-02-15',11394],
    [{...fixed,first:'Prorate by scheduled lessons'},counts,'2028-03-01',7251],
    [{first:'Remaining scheduled lessons'},counts,'2028-03-01',10050],
    [{first:'Full amount'},counts,'2028-03-01',20100],
    [{first:'Remaining scheduled lessons'},'&totalLessons=4&remainingLessons=0','2028-03-01',0],
  ]) {
    const api=nativeRates({plan})
    const result=await (await api.get(estimate+extra)).json()
    assert.deepEqual(result.tuitionEstimate,{cycleStart:'2028-02-01',serviceStart:'2028-02-04',cycleEndExclusive:end,tuitionCents})
    assert.equal(result.canWrite,false)
    assert.equal(result.revision,7)
    assert.deepEqual(api.calls.map(call=>call.p_action),['read'])
  }
  const full=await (await rateApi({plan:{first:'Remaining scheduled lessons'}}).get(estimate.replace('02-04','02-01')+'&totalLessons=3')).json()
  assert.equal(full.tuitionEstimate.tuitionCents,15075)
})

test('estimates reject stale settings, spoofed prices, invalid periods and unreliable lesson counts',async()=>{
  const plan={basis:'Fixed amount',first:'Prorate by scheduled lessons'}
  const params=estimate+'&totalLessons=4&remainingLessons=2'
  for(const [config,query] of [[{role:'admin'},params],[{row:{'students.account_id':student}},params],
    [{revision:8},params],[{},params.split('&revision')[0]+'&totalLessons=4&remainingLessons=2'],
    [{},params+'&price=1'],[{},params+'&totalLessons=4'],[{},params.replace('02-04','02-30')],
    [{},params.replace('02-04','01-31')],[{},params.replace('02-04','03-01')],
    [{},estimate],[{},estimate+'&totalLessons=4'],[{},estimate+'&totalLessons=0&remainingLessons=0'],
    [{},params.replace('Lessons=2','Lessons=5')],[{},params.replace('Lessons=2','Lessons=-1')],
    [{plan:{price:'9999999'}},params]]) {
    const result=await (await nativeRates({plan,...config}).get(query)).json()
    assert.ok(result.unavailable || result.error,query)
    assert.equal(result.tuitionEstimate,undefined)
  }
})

test('native school rates follow the authenticated academy even for identical catalogue IDs',async()=>{
  for (const [tenant,plan,unit,amountCents] of [['east',{basis:'Fixed amount',cadence:'Every two weeks',price:'120'},'twoWeeks',12000],
    ['west',{basis:'Per scheduled lesson',cadence:'Weekly',price:'35'},'scheduledLesson',3500]]) {
    const api=nativeRates({tenant,plan})
    const params=lookup.replace('tenant=school','tenant='+tenant)
    const response=await api.get(params+'&revision=7')
    assert.match(response.headers.get('cache-control'),/private, no-store/)
    assert.deepEqual(await response.json(),{rate:{amountCents,unit,cadence:plan.cadence,basis:plan.basis,firstPeriod:'Full amount'},revision:7,canWrite:false})
    assert.deepEqual(api.reads,['enrollments'])
    assert.deepEqual(JSON.parse(JSON.stringify(api.calls)),[{p_tenant:tenant,p_actor:'staff',p_auth_source:'supabase',p_action:'read'}])
    assert.equal((await api.get(params+'&revision=6')).status,409)
  }
})

test('native rates require a matching active private subscription before reading school settings',async()=>{
  for(const row of [{tenant_id:'other'},{student_id:id},{id:student},{'students.id':id},{'students.tenant_id':'other'},
    {'students.account_id':student},{status:'ended'},{service_type:'group'},{plan_name:'Single lesson'},{'custom_fields->>origin':'opus'}]) {
    const api=nativeRates({row})
    assert.deepEqual(await (await api.get(lookup)).json(),{unavailable:true,canWrite:false})
    assert.deepEqual(api.calls,[])
  }
  for(const config of [{role:'admin'},{permissions:['contacts.read']},{permissions:['subscriptions.read']},{review:true},
    {tenant:'other'},{env:{CONTACT_SUBSCRIPTION_RATES_ENABLED:'0'}},{env:{ENABLE_CONNECTED_SCHOOL_ONBOARDING:'false'}},
    {env:{OPUS_BILLING_READ_TENANT:'school'}},{env:{OPUS_BILLING_READ_AS_OF:'2026-12-19'}}]) {
    const api=nativeRates(config)
    const result=await (await api.get(lookup)).json()
    assert.ok(result.unavailable || result.error)
    assert.deepEqual(api.reads,[])
    assert.deepEqual(api.calls,[])
  }
  const failed=nativeRates({error:{message:'Unavailable'}})
  assert.equal((await (await failed.get(lookup)).json()).unavailable,true)
  assert.deepEqual(failed.calls,[])
})

const teaching = lookup.replace('Rate=1','Rate=teaching').replace('level1','level2')+'&revision=7'
const instructor = id.slice(0,-1)+'4'
function teachingApi({values, permissions, rows, ...config} = {}) {
  const reads = []
  const records = {enrollments:{instructor_person_id:instructor}, instructors:{person_id:instructor},
    people:{id:instructor,staff_status:'active'},...rows}
  const staff = {permissions: permissions ?? ['staff.read','contacts.read','subscriptions.read'],from(table) {
    const filters = {}
    reads.push({table,filters})
    return {select(){return this},eq(key,value){filters[key]=value;return this},async maybeSingle(){return {data:records[table],error:null}}}
  }}
  const teacher = {id:instructor,values:{serviceIds:'["piano"]',assignments:'[{"serviceId":"piano","maxLevel":2}]',...values}}
  return {...rateApi({staff,teachers:[teacher],levels:['level1','level2'],service:{levelIds:'["level1","level2"]'},
    plan:{basis:'Fixed amount'},...config}),reads}
}

test('teaching preflight uses the current private enrollment and active staff identity without disclosing either',async()=>{
  const api = teachingApi()
  const response = await api.get(teaching)
  assert.match(response.headers.get('cache-control'),/private, no-store/)
  assert.deepEqual(await response.json(),{currentInstructorTeachesLevel:true,revision:7,canWrite:false})
  assert.deepEqual(api.reads,[
    {table:'enrollments',filters:{tenant_id:'school',id:enrollment,student_id:student,status:'active',service_type:'private',
      'students.tenant_id':'school','students.account_id':id,'students.id':student}},
    {table:'instructors',filters:{tenant_id:'school',person_id:instructor}},
    {table:'people',filters:{tenant_id:'school',id:instructor}},
  ])
  for (const values of [{assignments:'[{"serviceId":"piano","maxLevel":1}]'},{serviceIds:'[]',assignments:'[]'}]) {
    assert.deepEqual(await (await teachingApi({values}).get(teaching)).json(),{currentInstructorTeachesLevel:false,revision:7,canWrite:false})
  }
})

test('teaching preflight rejects ambiguous, missing or inactive evidence',async()=>{
  for (const config of [{teachers:[]},{duplicate:'teachers'},{values:{assignments:'[]'}},{values:{assignments:'bad'}},
    {values:{assignments:'[{"serviceId":"piano","maxLevel":1},{"serviceId":"piano","maxLevel":2}]'}},
    {values:{assignments:'[{"serviceId":"piano","maxLevel":3}]'}},{values:{serviceIds:'[]'}},
    {rows:{enrollments:null}},{rows:{instructors:null}},{rows:{people:{id:instructor,staff_status:'archived'}}}]) {
    assert.deepEqual(await (await teachingApi(config).get(teaching)).json(),{unavailable:true,canWrite:false})
  }
})

test('teaching requests reject spoofed identities and stale or unscoped targets before staff reads',async()=>{
  for (const [config,params,status] of [[{role:'admin'},teaching,403],[{permissions:['contacts.read']},teaching,403],
    [{env:{CONTACT_SUBSCRIPTION_RATES_ENABLED:'0'}},teaching,404],[{},teaching.split('&revision')[0],400],
    [{},teaching+'&instructor='+instructor,400],[{revision:8},teaching,409],[{scope:{account:student}},teaching,200],
    [{},teaching.replace(student,id),200],[{},teaching.replace(enrollment,id),200],[{},teaching.replace('minutes=30','minutes=45'),200]]) {
    const api = teachingApi(config)
    const response = await api.get(params)
    assert.equal(response.status,status)
    if (status===200) assert.equal((await response.json()).unavailable,true)
    assert.deepEqual(api.reads,[])
  }
})

test('subscription options are scoped monthly catalogue prices, never migration instructions', async () => {
  const params = `&tenant=school&subscriptionRate=options&student=${student}&enrollment=${enrollment}`
  const plan = { basis:'Fixed amount', price:'200' }
  const api = rateApi({plan})
  assert.equal((await (await api.get()).json()).canReadSubscriptionRates,true)
  assert.equal(api.calls.length,1)
  const response = await api.get(params)
  assert.deepEqual(await response.json(),{tenant:'school',account:id,student,enrollment,revision:7,canWrite:false,
    options:[30,60].map(minutes=>({service:'piano',plan:'monthly',level:'level1',minutes,title:'Piano',levelName:'Level 1',priceCents:20000,
      cadence:'Monthly',basis:'Fixed amount',firstPeriod:'Full amount'}))})
  assert.equal(api.calls.length,3)
  assert.equal((await api.get(params+'&plan=monthly')).status,400)
  assert.equal((await api.get(params+'&revision=6')).status,409)
  assert.equal((await rateApi({role:'admin'}).get(params)).status,403)
  assert.equal((await rateApi({env:{CONTACT_SUBSCRIPTION_RATES_ENABLED:'0'}}).get(params)).status,404)
  for (const config of [{plan,levels:['level2']},{plan,duplicate:'plans'},{plan,service:{formats:'["group"]'}},
    {plan,service:{planIds:'["missing"]'}},{plan:{...plan,price:'bad'}}]) {
    assert.deepEqual((await (await rateApi(config).get(params)).json()).options,[])
  }
  const scheduled = await (await rateApi().get(params)).json()
  assert.deepEqual(scheduled.options,[30,60].map(minutes=>({service:'piano',plan:'monthly',level:'level1',minutes,
    title:'Piano',levelName:'Level 1',priceCents:5025,cadence:'Monthly',basis:'Per scheduled lesson',firstPeriod:'Full amount'})))
  const wrong = rateApi({plan})
  assert.equal((await (await wrong.get(params.replace(student,id))).json()).unavailable,true)
  assert.equal(wrong.calls.length,1)
})

test('scheduled-lesson options resolve private format prices and exclude unoffered pairs', async () => {
  const params = `&tenant=school&subscriptionRate=options&student=${student}&enrollment=${enrollment}`
  const prices = JSON.stringify([
    {format:'private',minutes:30,price:'45'},{format:'private',minutes:60,price:'80'},
    {format:'semi',minutes:30,price:'35'},{format:'semi',minutes:60,price:'73'},
  ])
  const planPriced = await (await rateApi({service:{formats:'["private","semi"]'},plan:{formatDurationPrices:prices}}).get(params)).json()
  assert.deepEqual(planPriced.options.map(item => [item.minutes,item.priceCents,item.basis]),
    [[30,4500,'Per scheduled lesson'],[60,8000,'Per scheduled lesson']])
  const own = {ownPrice:'Has its own price',formats:'["private","group"]',offeredPairs:JSON.stringify([
    {format:'private',minutes:30},{format:'group',minutes:60},
  ]),formatDurationPrices:JSON.stringify([
    {format:'private',minutes:30,price:'45'},{format:'group',minutes:60,price:'35'},
  ])}
  const ownApi = rateApi({service:own})
  const ownOptions = await (await ownApi.get(params)).json()
  assert.deepEqual(ownOptions.options.map(item => [item.minutes,item.priceCents]),[[30,4500]])
  assert.equal((await (await ownApi.get(lookup+'&revision=7')).json()).rate.amountCents,4500)
  assert.deepEqual(await (await ownApi.get(lookup.replace('minutes=30','minutes=60')+'&revision=7')).json(),
    {unavailable:true,canWrite:false})
})

test('subscription rates use only the requested school plan and report base units without funds or source data', async () => {
  const own = {ownPrice:'Has its own price',durationPrices:'[{"minutes":30,"price":"60"},{"minutes":60,"price":"95"}]'}
  for (const [config,amountCents,unit] of [[{},5025,'scheduledLesson'],[{plan:{basis:'Fixed amount',price:'200'}},20000,'month'],
    [{service:own},6000,'scheduledLesson'],[{plan:{durationPrices:'[{"minutes":30,"price":"45.01"}]'}},4501,'scheduledLesson']]) {
    const api = rateApi(config)
    const response = await api.get(lookup+'&revision=7')
    assert.match(response.headers.get('cache-control'),/private, no-store/)
    assert.deepEqual(await response.json(),{rate:{amountCents,unit,cadence:'Monthly',firstPeriod:'Full amount',
      basis:unit==='month'?'Fixed amount':'Per scheduled lesson'},revision:7,canWrite:false})
    assert.deepEqual(JSON.parse(JSON.stringify(api.calls)),[{p_tenant:'school',p_account:id,p_as_of:'2026-12-19'},
      {p_tenant:'school',p_actor:'staff',p_auth_source:'supabase',p_action:'read'}])
    assert.equal((await api.post(charge)).status,403)
  }
})

test('the same plan follows the saved onboarding terms at each revision without relabeling weekly prices as monthly', async () => {
  const params = `&tenant=school&subscriptionRate=options&student=${student}&enrollment=${enrollment}`
  for (const [cadence,unit,first] of [['Weekly','week','Full amount'],['Every two weeks','twoWeeks','Prorate by scheduled lessons'],
    ['Monthly','month','Prorate by calendar days'],['Weekly','scheduledLesson','Remaining scheduled lessons'],
    ['Monthly','scheduledLesson','Remaining scheduled lessons']]) {
    const basis = unit === 'scheduledLesson' ? 'Per scheduled lesson' : 'Fixed amount'
    const api = rateApi({revision:8,plan:{basis,cadence,first}})
    assert.equal((await api.get(lookup+'&revision=7')).status,409)
    assert.deepEqual(await (await api.get(lookup+'&revision=8')).json(),{
      rate:{amountCents:5025,unit,cadence,basis,firstPeriod:first},revision:8,canWrite:false})
    const {options} = await (await api.get(params+'&revision=8')).json()
    if (unit === 'month' || (unit === 'scheduledLesson' && cadence === 'Monthly')) assert.equal(options[0].firstPeriod,first)
    else assert.deepEqual(options,[])
  }
})

test('rate reads stop before school access on wrong scope, malformed parameters or revoked access', async () => {
  for (const [config,params,count] of [[{role:'admin'},lookup,0],[{review:true},lookup,0],
    [{env:{CONTACT_SUBSCRIPTION_RATES_ENABLED:'0'}},lookup,0],[{env:{ENABLE_CONNECTED_SCHOOL_ONBOARDING:'false'}},lookup,0],
    [{},lookup+'&plan=monthly',0],[{},lookup+'&price=1',0],[{},lookup.replace('tenant=school','tenant=wrong'),0],
    [{},lookup.replace(student,id),1],[{},lookup.replace(enrollment,id),1],[{scope:{account:student}},lookup,1],
    [{scope:{reviewedPlans:[]}},lookup,1],[{scope:{tenant:'wrong'}},lookup,1]]) {
    const api = rateApi(config)
    const body = await (await api.get(params)).json()
    assert.ok(body.error || body.unavailable)
    assert.equal(body.rate,undefined)
    assert.equal(api.calls.length,count)
  }
})

test('rate lookup rejects stale settings and never guesses missing, malformed or conflicting prices', async () => {
  assert.equal((await rateApi().get(lookup+'&revision=6')).status,409)
  for (const config of [{duplicate:'services'},{duplicate:'plans'},{levels:['level2']},{revision:null},
    {service:{planIds:'[]'}},{service:{formats:'["group"]'}},{service:{durations:'60'}},{service:{ownPrice:'Has its own price'}},
    {plan:{kind:'Single lesson'}},{plan:{cadence:'Quarterly'}},{plan:{cadence:''}},{plan:{first:''}},
    {plan:{basis:'Fixed amount',first:'Remaining scheduled lessons'}},{plan:{first:'Prorate by calendar days'}},
    {plan:{price:'12.345'}},{plan:{durationPrices:'bad'}},
    {plan:{durationPrices:'[{"minutes":60,"price":"40"}]'}},{plan:{durationPrices:'[{"minutes":30,"price":"40"},{}]'}},
    {plan:{durationPrices:'[{"minutes":30,"price":"40"},{"minutes":30,"price":"41"}]'}}]) {
    assert.deepEqual(await (await rateApi(config).get(lookup)).json(),{unavailable:true,canWrite:false},JSON.stringify(config))
  }
})

test('dated Opus reads never permit writes or fall back to native balances', async () => {
  const env = { OPUS_BILLING_READ_TENANT: 'school', OPUS_BILLING_READ_AS_OF: '2026-12-19' }
  const snapshot = { tenant:'school', account:id, name:'Test', students:[], asOf:'2026-12-19', expectedBalance:4000,
    invoiceCount:1, transactionCount:0, transactions:[], invoices:[{id:'invoice',reference:'INV',student:null,payerId:'p',
      status:'Open',due:'2026-12-22',totalCents:4000,recordedPaidCents:0,remainingCents:4000}] }
  const api = setup('owner',null,false,true,env,snapshot)
  assert.equal((await api.post(charge)).status,403)
  const result = await (await api.get()).json()
  assert.equal(result.canWrite,false)
  assert.equal(result.canOpenBillingForms,true)
  const reader = setup('admin',null,false,true,env,snapshot)
  const restricted = await (await reader.get()).json()
  assert.equal(restricted.canOpenBillingForms,false)
  assert.equal(restricted.canWrite,false)
  assert.equal((await reader.post(charge)).status,403)
  assert.equal(result.partialAsOf,env.OPUS_BILLING_READ_AS_OF)
  assert.equal(result.charges[0].balance.cents,4000)
  assert.deepEqual(JSON.parse(JSON.stringify(api.calls)),[{p_tenant:'school',p_account:id,p_as_of:'2026-12-19'}])
  for (const patch of [{account:'other'},{tenant:'other'},{asOf:'2026-12-18'},{invoiceCount:2},{expectedBalance:0}]) {
    const bad = setup('owner',null,false,true,env,{...snapshot,...patch})
    const unavailable = await (await bad.get()).json()
    assert.equal(unavailable.unavailable,true)
    assert.equal(unavailable.canOpenBillingForms,undefined)
    assert.equal(bad.calls.length,1)
  }
  for (const gated of [setup('owner',null,true,true,env,snapshot),setup('owner',null,false,true,{...env,OPUS_BILLING_READ_TENANT:'other'},snapshot)]) {
    assert.equal((await (await gated.get()).json()).unavailable,true)
    assert.equal(gated.calls.length,0)
  }
  const missing = setup('owner',{code:'PGRST202'},false,true,env,snapshot)
  assert.equal((await (await missing.get()).json()).unavailable,true)
  assert.equal(missing.calls.length,1)
})
test('read permission cannot create invoices or record payments',async()=>{
  const api = setup('admin')
  assert.equal((await (await api.get()).json()).canWrite,false)
  assert.equal((await api.post(charge)).status,403)
  assert.equal((await api.post({...charge,kind:'cash',expected:2400})).status,403)
  assert.equal(api.calls.length,1)
})
test('actual-data review never invokes billing RPCs or permits owner writes', async () => {
  const api = setup('owner', undefined, true)
  const result = await (await api.get()).json()
  assert.equal(result.unavailable, true)
  assert.equal(result.canWrite, false)
  assert.equal((await api.post(charge)).status, 403)
  assert.equal(api.calls.length, 0)
})
test('owner cannot issue, create or collect without explicit server write opt-in', async () => {
  const api = setup('owner', undefined, false, false)
  for (const body of [charge, { kind: 'issue', id }, { kind: 'cash', id, cents: 100, expected: 200 }]) {
    assert.equal((await api.post(body)).status, 403)
  }
  assert.equal(api.calls.length, 0)
  assert.equal((await (await api.get()).json()).canWrite, false)
})
test('owner writes use authorized tenant, actor and validated minor units only',async()=>{
  const api = setup('owner')
  assert.equal((await api.post(charge,'https://another.test')).status,403)
  for(const patch of [{cents:0},{credit:2400},{due:'2026-02-29'},{student:'x'},{kind:'cash',expected:200},{kind:'cash',cents:-1,expected:200},{kind:'delete'}]){
    assert.equal((await api.post({...charge,...patch})).status,400)
  }
  assert.equal(api.calls.length,0)
  assert.equal((await api.post({...charge,tenant:'other',actor:'other',paid:500})).status,200)
  const [call] = api.calls
  assert.equal(call.p_actor,'staff')
  assert.equal(call.p_tenant,'school')
  assert.equal(call.p_action.paid,undefined)
})

test('invoice details must add up and remain attached to the original charge', async () => {
  const api = setup('owner')
  const detail = {lines:[{description:'Book',quantity:2,rate:1200}],fields:[{label:'PO',value:'A10'}],message:'Thank you'}
  for (const patch of [{lines:[]},{fields:[null]},{message:42},{lines:[{description:'Book',quantity:1,rate:1200}]}]) {
    assert.equal((await api.post({...charge,detail:{...detail,...patch}})).status,400)
  }
  assert.equal(api.calls.length,0)
  assert.equal((await api.post({...charge,detail})).status,200)
  assert.deepEqual(JSON.parse(JSON.stringify(api.calls[0].p_action.detail)),detail)
})

test('missing storage gives a read-only contact view, never a zero balance or a successful write', async () => {
  const api = setup('owner',{code:'PGRST202'})
  assert.deepEqual(await (await api.get()).json(),{unavailable:true,canWrite:false})
  assert.equal((await api.post(charge)).status,503)
  assert.equal((await setup('owner',{code:'42501'}).get()).status,503)
})

test('a holder must have one explicit billing account, even across siblings', () => {
  const child = {account_id:'one',account_holders:[{person_id:'holder'}]}
  assert.equal(billing.holderBillingAccount('holder',[child,child]),'one')
  assert.equal(billing.holderBillingAccount('someone else',[child]),null)
  assert.equal(billing.holderBillingAccount('holder',[child,{...child,account_id:'two'}]),null)
})

test('subscription editing has one billing entry and a scoped profile entry with the same payer form', () => {
  const read = name => require('node:fs').readFileSync(require('node:path').join(__dirname, '../../components/contacts', name + '.tsx'), 'utf8')
  const panel = read('LiveContactPanel')
  const billing = read('ContactBilling')
  assert.doesNotMatch(panel, /setComingSoonFeature\('Manage subscription'/)
  assert.match(panel, /planAccess === planScope[\s\S]*student.tenant_id === tenantId[\s\S]*student.account_id === billingAccount[\s\S]*currentStudentEnrollments/)
  assert.match(billing, /reviewPlans && !localReview[\s\S]*item.student === profilePlan.student && item.subscriptionId === profilePlan.enrollment/)
  assert.match(billing, /render: lesson }/)
  assert.match(billing, /openPlan\(item\)}>Edit subscription/)
  assert.doesNotMatch(billing, /Change payer for|openPlan\(item, /)
  assert.equal(billing.match(/<SubscriptionEditor /g)?.length, 1)
  assert.match(billing, /<AddMethod payer=\{selectedPayer\} busy=\{busy\} manage=\{canManage \? manage : undefined\}/)
})

test('billing workspace preserves profile navigation and authoritative subscription presentation', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const panel = fs.readFileSync(path.join(__dirname, '../../components/contacts/LiveContactPanel.tsx'), 'utf8')
  const workspace = fs.readFileSync(path.join(__dirname, '../../components/contacts/ContactBilling.tsx'), 'utf8')
  assert.match(panel, /fullScreen=\{mobile \|\| !!workspace\}/)
  assert.match(panel, /back=\{\(\) => setBillingOpen\(false\)\}/)
  assert.match(panel, /\(initialSection === 'billing' \|\| initialSection === 'funding'\) && !fundingOnly/)
  assert.ok(panel.includes("if (next === 'billing' && billingProps) return openBilling()"))
  assert.ok(panel.includes("...(billingProps ? [{ key: 'billing' as const"))
  assert.ok(panel.includes("initialSection === 'funding' ? 'arrangements' : 'overview'"))
  assert.match(workspace, /useState\(student \|\| ''\)/)
  assert.match(panel, /enrollment.status === 'active' \? \{ key: 'active'/)
  assert.match(panel, /profile_ended_enrollments/)
  assert.match(panel, /ContactProfileLink name=\{teacher\}/)
  assert.match(panel, /<ContactBilling \{...workspace\} contactName=\{name\}/)
  assert.doesNotMatch(workspace, /Manage billing|key: 'subscriptions'|key: 'funding'/)
  assert.match(workspace, /<BillingFundingSummary/)
  assert.match(panel, /fundingOnly \? \[\{ key: 'funding'/)
  assert.match(panel, /\.\.\.\(fundingAvailable \? \[\{ key: 'funding' as const, label: 'Funding Program' \}\] : \[\]\)/)
})

test('the only invoice creation entry belongs to the Invoices section', () => {
  const views = fs.readFileSync(path.join(__dirname, '../../components/contacts/BillingViews.tsx'),'utf8')
  const panel = fs.readFileSync(path.join(__dirname, '../../components/contacts/ContactBilling.tsx'),'utf8')
  assert.equal(views.match(/onClick=\{create\}/g)?.length, 1)
  assert.match(views, /aria-label="Invoice status"[\s\S]*\(data.canWrite \|\| data.canOpenBillingForms\) && <Button[^>]+onClick=\{create\}>Create invoice/)
  assert.doesNotMatch(panel, /<Button[^>]+>Create invoice/)
})

test('partial receipts follow due date unless staff selected a specific invoice', () => {
  const open = [{...charge,id:'later',due:'2026-12-18'}, {...charge,id:'first',paid:900}, {...charge,draft:true}]
  const split = billing.paymentPreview(open,null,1500)
  assert.equal(split.expected,3100)
  assert.deepEqual(JSON.parse(JSON.stringify(split.allocations)),[{charge:'first',cents:1100},{charge:'later',cents:400}])
  const selected = billing.paymentPreview(open,'later',1500)
  assert.equal(selected.expected,2000)
  assert.equal(selected.allocations.length,1)
  assert.equal(selected.allocations[0].charge,'later')
})

test('manual payments require owner access, a valid receipt and matching amounts', async () => {
  const api = setup('owner')
  const receipt = { kind:'record',id,method:'Cheque',date:'2020-02-29',student:null,invoice:id,
    cents:400,expected:500,payer:'A. Lee',reference:'123',allocations:[{charge:id,cents:400}] }
  assert.equal((await setup('admin').post(receipt)).status,403)
  for (const bad of [{method:'Card'},{method:'Cash'},{date:'2026-02-30'},{date:'2099-01-01'},
    {reference:4},{payer:' '},{expected:300},{invoice:'other'},{allocations:[null]},{allocations:[]},{cents:401}]) {
    assert.equal((await api.post({...receipt,...bad})).status,400)
  }
  assert.equal(api.calls.length,0)
  for(const method of billing.paymentMethods) {
    assert.equal((await api.post({...receipt,method,reference:'',actor:'fake'})).status,200)
    assert.equal(api.calls.at(-1).p_action.actor,undefined)
  }
  const missing = setup('owner',{code:'PGRST202'})
  assert.equal((await missing.post(receipt)).status,503)
  assert.equal(missing.calls.length,1)
})


test('dated limited account totals keep later December dues separate from January', () => {
  const data = { partialAsOf:'2026-12-21', balancesVerified:true }
  const charges = [{...charge,credit:0,due:'2026-12-30'}, {...charge,credit:0,due:'2027-01-01',cents:13200}]
  const figures = billing.billingFigures(data,charges,'2027-03-01')
  assert.equal(figures.outstanding,2400)
  assert.equal(figures.overdue,0)
  assert.equal(figures.first,'Outstanding')
  assert.equal(figures.second,'Overdue')
  assert.equal(billing.billingFigures({...data,balancesVerified:false},charges,'2027-03-01').outstanding,null)
  assert.equal(billing.billingFigures({},charges,'2027-03-01').outstanding,15600)
})

test('native billing rejects unsupported discounts before calling storage', async () => {
  const api = setup('owner')
  for (const kind of ['create', 'record']) {
    const response = await api.post({ ...charge, kind, discount: 100 })
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, /Discounts/)
  }
  assert.equal(api.calls.length, 0)
})

const change = lookup.replace('Rate=1','Rate=migration')+'&revision=7&effectiveFrom=2028-04-07'
test('migration review keeps verified current terms separate from the proposed school rate',async()=>{
  const data={firstGap:null,missingTotals:0,incompleteCoverage:0,unlinkedInvoices:0,effectiveFrom:'2028-04-07',currentRateCents:7000,periodReviewRequired:true,blockingInvoices:[id]}
  const api=nativeRates({migration:{data}})
  const body=await (await api.get(change)).json()
  assert.deepEqual(body.migrationReview,data)
  assert.equal(body.proposedRate.amountCents,5025)
  assert.equal(body.canWrite,false)
  assert.deepEqual(JSON.parse(JSON.stringify(api.calls.at(-1))),{
    p_tenant:'school',p_account:id,p_student:student,p_enrollment:enrollment,p_effective:'2028-04-07',
  })
  for(const migration of [{data:null},{data,error:{code:'PGRST202'}},{data:{...data,effectiveFrom:'2028-04-08'}}]){
    const missing=nativeRates({migration})
    assert.deepEqual(await (await missing.get(change)).json(),{unavailable:true,canWrite:false})
    assert.equal(missing.calls.length,2)
  }
})
test('migration review blocks stale pricing, wrong scope, invalid dates and Opus accounts',async()=>{
  for(const [api,suffix,status] of [
    [nativeRates(),change.replace('04-07','02-30'),400],
    [nativeRates(),change+'&effectiveFrom=2028-04-07',400],
    [nativeRates(),change.replace('&revision=7',''),400],
    [nativeRates({revision:8}),change,409],
    [nativeRates({permissions:['contacts.read']}),change,403],
    [nativeRates({role:'staff'}),change,403],
    [rateApi(),change,404],
  ]){
    assert.equal((await api.get(suffix)).status,status)
    assert.ok(!api.calls.some(args=>args.p_effective))
  }
  const wrong=nativeRates({row:{student_id:id}})
  assert.equal((await (await wrong.get(change)).json()).unavailable,true)
  assert.equal(wrong.calls.length,0)
})
test('overlapping issue returns a conflict without falling back to a second billing command',async()=>{
  const api=setup('owner',{code:'PT409'})
  assert.equal((await api.post({kind:'issue',id})).status,409)
  assert.equal(api.calls.length,1)
})

test('manual billing cannot discard subscription coverage and issue an untracked invoice',async()=>{
  const api=setup('owner')
  for(const command of [{...charge,subscriptionId:id},{kind:'issue',id,periods:[id]},
    {...charge,detail:{lines:[{description:'Book',quantity:2,rate:1200,periodId:id}],fields:[],message:''}}]){
    assert.equal((await api.post(command)).status,409)
  }
  assert.equal(api.calls.length,0)
})

test('only eligible owners receive native review links and an enrollment outage preserves billing history',async()=>{
  const env={CONTACT_SUBSCRIPTION_RATES_ENABLED:'1', ENABLE_CONNECTED_SCHOOL_ONBOARDING:'true'}
  const data={charges:[charge]}
  const permissions=['contacts.read','subscriptions.read']
  const filters={}
  const from=table=>{
    assert.equal(table,'enrollments')
    return {select(){return this},eq(key,value){filters[key]=value;return this},
      data:[{id:enrollment,student_id:student}]}
  }
  const read=async(role,staff)=> (await setup(role,null,false,false,env,data,null,staff).get()).json()
  assert.deepEqual((await read('owner',{permissions,from})).nativeReviewPlans,[{student,enrollment}])
  assert.deepEqual(filters,{tenant_id:'school','students.tenant_id':'school','students.account_id':id,
    status:'active',service_type:'private',plan_name:'Ongoing subscription','custom_fields->>origin':'native_enrollment_v1'})
  for(const result of [await read('owner',{permissions,from(){throw Error()}}),
    await read('owner',{permissions:['contacts.read'],from}),await read('staff',{permissions,from})]){
    assert.deepEqual(result,{...data,canWrite:false})
  }
})

test('missing historical evidence stays distinct from a clean migration review',async()=>{
  const effectiveFrom='2028-04-07'
  const review=async data=>(await nativeRates({migration:{data}}).get(change)).json()
  const missing={effectiveFrom,missingTerms:true}
  assert.deepEqual((await review({...missing,privateNote:'omit'})).migrationReview,missing)
  const data={effectiveFrom,firstGap:{start:'2028-02-23',last:'2028-02-29'},missingTotals:1,
    incompleteCoverage:2,unlinkedInvoices:1,periodReviewRequired:false,currentRateCents:7000,blockingInvoices:[]}
  assert.deepEqual((await review(data)).migrationReview,data)
  for(const patch of [{firstGap:undefined},{firstGap:{start:'2028-02-30',last:'2028-03-01'}},
    {firstGap:{start:'2028-04-01',last:effectiveFrom}},{incompleteCoverage:-1},{missingTotals:null},{unlinkedInvoices:0.1}]){
    assert.deepEqual(await review({...data,...patch}),{unavailable:true,canWrite:false})
  }
})

test('reconciliation previews use verified native scope, explicit dates and current school revision',async()=>{
  const request=change+'&invoice='+id+'&serviceStart=2028-03-01&serviceLast=2028-03-31&issued=2028-02-25'
  const data={status:'preview',invoice:id,start:'2028-03-01',last:'2028-03-31',issued:'2028-02-25',cents:18000,
    remainingStart:null,gapLast:'2028-03-31'}
  const api=nativeRates({reconciliation:{data}})
  assert.deepEqual(await (await api.get(request)).json(),{preview:data,revision:7,canWrite:false})
  assert.deepEqual(JSON.parse(JSON.stringify(api.calls.at(-1))),{p_tenant:'school',p_account:id,p_student:student,
    p_enrollment:enrollment,p_effective:'2028-04-07',p_invoice:id,p_start:data.start,p_last:data.last,p_issued:data.issued})
  for(const suffix of [request+'&invoice='+id,request.replace('03-31','04-07'),request.replace('03-01','02-30'),
    request.replace('02-25','02-31'),request.split('&issued')[0],request.replace(id,'invalid')]){
    assert.equal((await nativeRates().get(suffix)).status,400)
  }
  assert.equal((await nativeRates({revision:9}).get(request)).status,409)
  assert.equal((await nativeRates({role:'staff'}).get(request)).status,403)
  assert.equal((await rateApi().get(request)).status,404)
  for(const reconciliation of [{data:null},{data:{...data,invoice:student}},{data,error:{code:'PGRST202'}}]){
    const blocked=nativeRates({reconciliation})
    assert.deepEqual(await (await blocked.get(request)).json(),{unavailable:true,canWrite:false})
    assert.equal(blocked.calls.length,2)
  }
})

test('current tuition survives missing Opus history and never fills a balance or grants writes',async()=>{
  const outlook={data:{tenant:'school',account:id,month:'2027-01-01',subscriptions:[
    {student,enrollment,title:'Piano',terms:{basis:'Fixed amount',cadence:'Monthly',rate:18000}}]}}
  const staff={permissions:['contacts.read','subscriptions.read'],outlook}
  const api=rateApi({staff})
  const data=await (await api.get()).json()
  assert.deepEqual(api.calls.map(x=>x.p_account),[id,id])
  assert.equal(data.outlook[0].rate,18000)
  assert.equal(data.outlook[0].reference,20000)
  assert.equal(data.canWrite,false)
  assert.equal(data.charges[0].balance.cents,0)
  const missing=await (await rateApi({staff,scope:{invoiceCount:2}}).get()).json()
  assert.equal(missing.unavailable,true)
  assert.equal(missing.outlook[0].rate,18000)
  assert.equal(missing.outlook[0].reference,undefined)
  assert.equal(missing.charges,undefined)
  const native=await (await setup('owner',null,false,false,{}, {charges:[]},null,staff).get()).json()
  assert.equal(native.outlook[0].rate,18000)
  for(const config of [{role:'admin',staff},{staff:{...staff,permissions:['contacts.read']}},
    {staff:{...staff,outlook:{data:{...outlook.data,account:'other'}}}},{staff:{...staff,outlook:{error:true}}}]) {
    const result=await (await rateApi(config).get()).json()
    assert.equal(result.outlook,undefined)
    assert.equal(result.charges[0].balance.cents,0)
  }
})

test('owner can invoice a studio rental and rehearsal time without a student or subscription', async () => {
  const school = {data:{revision:1,setup:{services:[
    {id:'studio',values:{name:'Studio session',bookingKind:'room',durations:'30, 60',durationPrices:'[{"minutes":60,"price":"85.50"}]',internal:'private'}},
    {id:'space',values:{name:'Rehearsal space',bookingKind:'rehearsal',planIds:'["once"]'}},
    {id:'hidden',values:{name:'Closed',enabled:'No'}},
  ],plans:[{id:'once',values:{kind:'Single lesson',price:'25'}}]}}}
  const env = {ENABLE_CONNECTED_SCHOOL_ONBOARDING:'true'}
  const api = setup('owner',null,false,true,env,{students:[],charges:[],detailed:true},school)
  const {services} = await (await api.get('&invoiceServices=1')).json()
  assert.deepEqual(services.map(s=>[s.description,s.cents]),[
    ['Studio session · 30 min',null],['Studio session · 60 min',8550],['Rehearsal space',2500],
  ])
  assert.equal(JSON.stringify(services).includes('private'),false)
  assert.equal(api.calls[0].p_tenant,'school')
  assert.equal(api.calls[0].p_actor,'staff')
  const lines = services.slice(1).map(({description,cents},i)=>({description,quantity:i+1,rate:cents}))
  const invoice = {...charge,description:lines[0].description,cents:13550,credit:0,detail:{lines,fields:[],message:''}}
  assert.equal((await api.post(invoice)).status,200)
  assert.equal(api.calls.at(-1).p_action.student,null)
  assert.deepEqual(JSON.parse(JSON.stringify(api.calls.at(-1).p_action.detail.lines)),lines)
  assert.equal((await api.post({...invoice,cents:13551})).status,400)
  const staff = setup('admin',null,false,true,env,undefined,school)
  assert.equal((await staff.get('&invoiceServices=1')).status,403)
  assert.equal(staff.calls.length,0)
})

test('invoice choices respect format and duration, never substitute tuition for a single purchase', async () => {
  const {invoiceServices} = rateHarness.load('lib/contact-invoice-services.ts')
  const values = {name:'Tiny Keys',formats:'["private","group"]',durations:'30,45',ownPrice:'Has its own price',
    offeredPairs:'[{"format":"private","minutes":30},{"format":"group","minutes":45}]',
    formatDurationPrices:'[{"format":"private","minutes":30,"price":"40"},{"format":"group","minutes":45,"price":"35"}]'}
  const choices = invoiceServices({services:[{id:'tiny',values}]})
  assert.deepEqual(Array.from(choices,s=>[s.description,s.cents]),[
    ['Tiny Keys · Private · 30 min',4000],['Tiny Keys · Group · 45 min',3500],
  ])
  const review = await (await rateApi().get('&invoiceServices=1')).json()
  assert.equal(review.canWrite,undefined)
  assert.deepEqual(review.services.map(s=>s.cents),[null,null])
  const single = await (await rateApi({plan:{kind:'Single lesson'}}).get('&invoiceServices=1')).json()
  assert.deepEqual(single.services.map(s=>s.cents),[5025,5025])
})

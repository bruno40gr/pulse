/* eslint-disable @typescript-eslint/no-require-imports -- Test the actual route with an isolated membership and RPC. */
const {test} = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function load(file, deps = {}) {
  const exports = {}
  const source = fs.readFileSync(path.join(__dirname, '../..', file + '.ts'), 'utf8')
  const {outputText} = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS}})
  vm.runInNewContext(outputText, {exports, URL, Response, require: key => deps[key]})
  return exports
}
const billing = load('lib/contact-billing')
const id = '00000000-0000-4000-8000-000000000001'
const charge = {kind:'create', id, description:'Book', cents:2400, credit:400, draft:false, student:null, due:'2026-12-16',paid:0}
test('balances exclude drafts, credits, payments and amounts due today from overdue', () => {
  const result = billing.totals([charge, {...charge, draft:true}, {...charge,paid:500,due:'2026-12-15'}], '2026-12-16')
  assert.equal(result.outstanding,3500)
  assert.equal(result.overdue,1500)
  assert.equal(billing.cents('4.01'),401)
  for (const input of ['-1','0.001','1e2','']) assert.ok(Number.isNaN(billing.cents(input)))
})
function setup(roleKey, error) {
  const calls = []
  const route = load('app/api/contacts/billing/route', {
    '@/lib/tenant-request': {authorizeTenantRequest: async (_, opts) => {
      assert.equal(opts.permission, 'billing.read')
      assert.equal(opts.allowDemo,false)
      return {ok:true,tenantId:'school',context:{roleKey,membershipId:'staff',permissions:new Set(['contacts.read'])}}
    }},
    '@/lib/supabase/admin': {supabaseAdmin:{rpc:async (_,args)=>{calls.push(args);return {error,data:{charges:[]}}}}},
    '@/lib/permissions':load('lib/permissions'),
    '@/lib/band-creation-draft':load('lib/band-creation-draft'),
    '@/lib/contact-billing':billing,
  })
  const url = 'https://school.test/api/contacts/billing?account='+id
  return {calls, get:()=>route.GET(new Request(url)),post:(body,origin='https://school.test')=>route.POST(new Request(url,{
    method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body),
  }))}
}
test('read permission cannot create invoices or record payments',async()=>{
  const api = setup('admin')
  assert.equal((await (await api.get()).json()).canWrite,false)
  assert.equal((await api.post(charge)).status,403)
  assert.equal((await api.post({...charge,kind:'cash',expected:2400})).status,403)
  assert.equal(api.calls.length,1)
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

test('the only invoice creation entry belongs to the Invoices section', () => {
  const views = fs.readFileSync(path.join(__dirname, '../../components/contacts/BillingViews.tsx'),'utf8')
  const panel = fs.readFileSync(path.join(__dirname, '../../components/contacts/ContactBilling.tsx'),'utf8')
  assert.equal(views.match(/onClick=\{create\}/g)?.length, 1)
  assert.match(views, /aria-label="Invoice status"[\s\S]*data.canWrite && <Button[^>]+onClick=\{create\}>Create invoice/)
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

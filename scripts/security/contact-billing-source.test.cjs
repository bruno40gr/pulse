/* eslint-disable @typescript-eslint/no-require-imports -- Execute pure billing contracts without network. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const vm = require('node:vm')
function load(file) {
  const exports = {}
  const source = fs.readFileSync(path.resolve(__dirname, '../../', file + '.ts'), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } })
  vm.runInNewContext(outputText, { exports, require: name => load(path.posix.join(path.posix.dirname(file), name)) })
  return exports
}
const { createSourceBillingReview } = load('lib/academy/contact-billing-source-review')
const { remaining, totals, isReceipt, invoiceAmount, validDetail } = load('lib/contact-billing')
const { readOnlySourceBilling, reviewedSourceBilling } = load('lib/contact-billing-source')
test('reviewed plan fields cannot supply a payment, method or editable assignment', () => {
  const scope = {tenant:'school',account:'test',asOf:'2026-12-21'}
  const plan = {enrollment:'lesson',student:'student',payerName:'Test Holder',priceCents:4000,frequency:'Monthly plan'}
  const read = reviewedPlans => reviewedSourceBilling({...scope,reviewedPlans,name:'Test',students:[],transactions:[],
    invoiceCount:1,transactionCount:0,expectedBalance:0,invoices:[{id:'a',reference:'a',student:null,payerId:'payer',
      status:'Closed',due:scope.asOf,totalCents:0,recordedPaidCents:0,remainingCents:0}]},scope)
  const data = read([{...plan,methodId:'hidden',nextPayment:{date:'2027-01-01',cents:4000},client_ref:'hidden',
    nextInvoice:{date:'2027-01-01',cents:4000},effectiveFrom:'2027-01-01'}])
  assert.deepEqual(JSON.parse(JSON.stringify(data.reviewedPlans)),[plan])
  assert.equal(data.arrangements,undefined)
  assert.equal(data.canWrite,false)
  assert.equal(read([{...plan,priceCents:0}]).reviewedPlans[0].priceCents,0)
  assert.throws(()=>read([plan,plan]))
  assert.throws(()=>read([{...plan,priceCents:-1}]))
  assert.throws(()=>read([{...plan,frequency:'guessed'}]))
})

test('reviewed balances require real snapshot and due dates; a future due date is not a next invoice', () => {
  function read(asOf, due) {
    const scope = {tenant:'school',account:'test',asOf}
    return reviewedSourceBilling({...scope,name:'Test',students:[],transactions:[],invoiceCount:1,transactionCount:0,
      expectedBalance:4000,invoices:[{id:'a',reference:'a',student:null,payerId:'payer',status:'Open',due,
        totalCents:4000,recordedPaidCents:0,remainingCents:4000}]},scope)
  }
  const data = read('2028-02-29','2028-03-01')
  assert.equal(data.balancesVerified,true)
  assert.equal(data.charges[0].due,'2028-03-01')
  assert.equal(data.arrangements,undefined)
  for (const invalid of [undefined,null,'','0000-01-01','2026-02-29','2028-02-30','2028-04-31','2028-03-01T00:00:00Z']) {
    assert.throws(()=>read(invalid,'2028-03-01'),/Incomplete billing snapshot/)
    assert.throws(()=>read('2028-02-29',invalid),/Invalid verified invoice/)
  }
})
test('reviewed checks apply without receipt eligibility; failures and signed reversals preserve debt', () => {
  const scope = {tenant:'school',account:'test',asOf:'2026-12-19'}
  const invoice = {id:'a',reference:'#same',student:null,payerId:'payer',due:scope.asOf,
    status:'Open',totalCents:12000,recordedPaidCents:8000,remainingCents:4000}
  const check = {id:'check',charge:'a',payerId:'payer',source:'opus1',date:scope.asOf,sourceStatus:'Successful',
    method:'Check',cents:8000,receiptEligible:false,evidence:'matched_recorded_check'}
  const snapshot = {...scope,name:'Test',students:[],invoiceCount:3,transactionCount:3,expectedBalance:4000,
    invoices:[invoice,{...invoice,id:'b',status:'Closed',totalCents:null,recordedPaidCents:0,remainingCents:0},
      {...invoice,id:'v',status:'Voided',recordedPaidCents:0,remainingCents:0}],
    transactions:[check,{...check,id:'failed',charge:'b',method:'Credit Card',sourceStatus:'Failed',evidence:'failed_attempt'},
      {...check,id:'return',charge:'v',method:'Cash',cents:-12000,evidence:'cash_reversal',cashHistory:{kind:'reversal',cashReturnVerified:false}}]}
  const data = reviewedSourceBilling(snapshot,scope)
  assert.equal(data.transactions.filter(isReceipt).length,0)
  const { isRecordedPayment, recentBillingActivity, transactionStatus } = load('lib/contact-billing')
  assert.deepEqual(Array.from(data.transactions, isRecordedPayment), [true,false,false])
  assert.equal(isRecordedPayment(check), false)
  assert.equal(transactionStatus(check),'Unverified')
  assert.equal(transactionStatus(data.transactions[0]),'Recorded')
  const cash = reviewedSourceBilling({...snapshot,transactions:[{...check,method:'Cash',evidence:'matched_recorded_cash'},...snapshot.transactions.slice(1)]},scope)
  assert.equal(isRecordedPayment(cash.transactions[0]),true)
  assert.equal(isReceipt(cash.transactions[0]),false)
  for (const patch of [{sourceStatus:'Failed'},{cents:-1},{method:'Credit Card'},{receiptEligible:true},{settlementVerified:true}]) {
    assert.equal(isRecordedPayment({...data.transactions[0],...patch}),false)
  }
  const events = recentBillingActivity(data.charges, data.transactions)
  assert.equal(events.filter(e=>e.cents===8000 && e.invoiceId==='a' && e.kind==='Check').length,1)
  assert.equal(recentBillingActivity(cash.charges,cash.transactions).filter(e=>e.kind==='Cash').length,1)
  assert.equal(events.filter(e=>e.cents<0).length,1)
  assert.equal(recentBillingActivity([],data.transactions).length,0)
  assert.equal(data.charges[0].paid,8000)
  assert.equal(invoiceAmount(data.charges[1]),null)
  assert.equal(remaining(data.charges[2]),0)
  assert.equal(totals(data.charges,scope.asOf,data.balancesVerified).outstanding,4000)
  for (const patch of [{recordedPayment:true},{receiptEligible:true},{evidence:''},{id:'failed'},{charge:'b'},{cents:1}]) {
    assert.throws(()=>reviewedSourceBilling({...snapshot,transactions:[{...check,...patch},...snapshot.transactions.slice(1)]},scope))
  }
  assert.throws(()=>reviewedSourceBilling({...snapshot,invoices:[{...invoice,student:'other'},...snapshot.invoices.slice(1)]},scope))
})
test('an explicit customer fee counts once as an ordinary invoice line', () => {
  const detail = { fields: [], message: '', lines: [
    { description: 'Piano lessons', quantity: 1, rate: 10500 },
    { description: 'Processing fee', quantity: 1, rate: 300 },
  ] }
  assert.equal(validDetail(detail, 10800), true)
  assert.equal(validDetail(detail, 10500), false)
  assert.equal(validDetail(detail, 11100), false)
})
test('two distinct $52.50 card payments do not establish a $105 invoice remaining balance', () => {
  const data = createSourceBillingReview()
  const split = data.charges[0]
  assert.equal(split.cents, 10500)
  assert.equal(split.paid, 10500)
  const payments = data.transactions.filter(t => t.charge === split.id && isReceipt(t))
  assert.equal(payments.length, 2)
  assert.notEqual(payments[0].id, payments[1].id)
  assert.equal(payments[0].cents, 5250)
  assert.equal(payments[0].surchargeCents, 300)
  assert.equal(payments[1].surchargeCents, undefined)
  assert.equal(payments[0].method, 'Credit Card')
  assert.equal(payments[0].postedDate, '2026-12-10')
  assert.equal(payments[0].fundedDate, '2026-12-12')
  assert.equal(remaining(split), null)
  assert.equal(data.canWrite, false)
  assert.equal(data.canEditArrangements, false)
})
test('partial, unknown and empty unverified accounts never report zero owed', () => {
  const data = createSourceBillingReview()
  assert.equal(data.charges[1].paid, 5250)
  assert.equal(remaining(data.charges[1]), null)
  assert.equal(invoiceAmount(data.charges[2]), null)
  assert.equal(totals(data.charges, '2026-12-17', data.balancesVerified).outstanding, null)
  assert.equal(totals([], '2026-12-17', false).outstanding, null)
  assert.equal(data.transactions.filter(isReceipt).length, 3)
  assert.equal(isReceipt(data.transactions.find(t => t.sourceStatus === 'Failed')), false)
  assert.ok(data.charges.every(c => !c.detail && !c.payerId))
})
test('normalized snapshot boundary rejects cross-account data and never trusts supplied balances', () => {
  const snapshot = { tenant: 'tenant', account: 'account', name: 'Test', students: [], invoices: [], transactions: [] }
  assert.throws(() => readOnlySourceBilling(snapshot, { tenant: 'other', account: 'account' }))
  const data = readOnlySourceBilling(snapshot, snapshot)
  assert.equal(data.balancesVerified, false)
  assert.equal(data.canWrite, false)
})

test('a source payment keeps its processing fee separate from the customer amount', () => {
  const invoice = { id: 'invoice', reference: 'INV', student: null,
    status: 'Closed', due: '2026-12-16', totalCents: 1000, recordedPaidCents: 1000 }
  const payment = { id: 'payment', charge: 'invoice', date: '2026-12-16', cents: 1000,
    surchargeCents: 300, payerId: 'payer', method: 'Credit Card', source: 'opus1',
    sourceStatus: 'Successful', receiptEligible: true }
  const snapshot = { tenant: 'tenant', account: 'account', name: 'Test', students: [], invoices: [invoice], transactions: [payment] }
  const data = readOnlySourceBilling(snapshot, snapshot)
  assert.equal(data.transactions[0].surchargeCents, 300)
  assert.equal(data.transactions[0].cents, 1000)
  assert.equal(data.charges[0].paid, 1000)
  assert.throws(() => readOnlySourceBilling({ ...snapshot, transactions: [{ ...payment, surchargeCents: -1 }] }, snapshot))
  assert.throws(() => readOnlySourceBilling({ ...snapshot, transactions: [{ ...payment, surchargeCents: 1001 }] }, snapshot))
})
test('billing writes are opt-in on the server, not enabled by owner role alone', () => {
  const route = fs.readFileSync(path.resolve(__dirname, '../../app/api/contacts/billing/route.ts'), 'utf8')
  assert.ok(route.includes("owner && process.env.CONTACT_BILLING_WRITES_ENABLED === '1'"))
  assert.ok(route.indexOf('if (write && !canWrite)') < route.indexOf('supabaseAdmin.rpc'))
})
test('voided cash history is linked without posting receipts or confirming cash out', () => {
  const data = load('lib/academy/contact-billing-source-review').createCashReversalReview()
  assert.equal(data.transactions.filter(isReceipt).length, 0)
  assert.equal(data.transactions.filter(p => p.cashHistory.kind === 'reversal').reduce((sum, p) => sum + p.cents, 0), -30000)
  assert.ok(data.charges.every(c => c.paid === 0 && c.sourceStatus === 'Voided'))
  const reversal = data.transactions[0]
  const original = data.transactions.find(p => p.id === reversal.cashHistory.originalId)
  const scope = { tenant: 'school', account: 'test' }
  const run = transactions => readOnlySourceBilling({ ...scope, name: 'Test', students: [], transactions,
    invoices: [{ id: reversal.charge, reference: 'test', status: 'Voided', student: null, due: '2026-10-01',
      totalCents: original.cents, recordedPaidCents: 0 }] }, scope)
  assert.throws(() => run([reversal]))
  assert.throws(() => run([reversal, { ...original, payerId: 'other' }]))
  assert.throws(() => run([{ ...reversal, cashHistory: { ...reversal.cashHistory, cashReturnVerified: true } }, original]))
  const missing = run([{ ...reversal, cashHistory: { kind: 'reversal', cashReturnVerified: false } }])
  assert.equal(isReceipt(missing.transactions[0]), false)
})

test('a zero balance cannot relabel a voided invoice as paid', () => {
  const { invoiceDisplayStatus } = load('lib/contact-billing')
  const bill = { draft: false, sourceStatus: 'Voided', balance: { verified: true, cents: 0 } }
  assert.equal(invoiceDisplayStatus(bill, '2026-12-20'), 'Voided')
  assert.equal(invoiceDisplayStatus({ ...bill, balance: undefined, source: 'opus1' }, '2026-12-20'), 'Voided')
  assert.equal(invoiceDisplayStatus({ ...bill, sourceStatus: undefined }, '2026-12-20'), 'Paid')
})

test('history labels separate attempts, refunds and cash reversals from receipts', () => {
  const { transactionStatus } = load('lib/contact-billing')
  const payment = { id: 'pay', charge: 'one', date: '2026-10-01', cents: 15000 }
  assert.equal(transactionStatus(payment), 'Successful')
  for (const sourceStatus of ['Failed', 'Processing', 'Refunded', 'Partially refunded', 'Voided', 'Reversed']) {
    const attempt = { ...payment, sourceStatus, receiptEligible: true }
    assert.equal(transactionStatus(attempt), sourceStatus)
    assert.equal(isReceipt(attempt), false)
  }
  assert.equal(transactionStatus({ ...payment, sourceStatus: 'Successful', cents: -15000 }), 'Unverified')
  const cash = load('lib/academy/contact-billing-source-review').createCashReversalReview()
  for (const entry of cash.transactions) assert.equal(transactionStatus(entry), 'Reversed')
})

test('activity preserves attempted amounts and invoice links after partial or full settlement', () => {
  const { recentBillingActivity, remaining } = load('lib/contact-billing')
  const bill = { id: 'one', cents: 16000, paid: 4000, credit: 0, draft: false }
  const failed = { id: 'first', charge: bill.id, sourceStatus: 'Failed', cents: 16000, date: '2026-10-01', failureReason: 'Insufficient funds' }
  const paid = { id: 'second', charge: bill.id, cents: 4000, date: '2026-10-02' }
  for (const amount of [4000, 16000]) {
    const invoice = { ...bill, paid: amount }
    const events = recentBillingActivity([invoice], [failed, { ...paid, cents: amount }, { ...failed, charge: 'other' }])
    assert.equal(events.length, 2)
    assert.equal(events[0].kind, 'Payment received')
    assert.equal(events[1].kind, 'Payment failed')
    assert.equal(events[1].invoiceId, invoice.id)
    assert.equal(events[1].description, 'Insufficient funds')
    assert.equal(events[1].cents, 16000)
    assert.equal(remaining(invoice), 16000 - amount)
  }
})

test('activity shows only signed return events, not their originals or unknown negatives', () => {
  const { recentBillingActivity } = load('lib/contact-billing')
  const tx = { id: 'refund', charge: 'one', cents: -16000, sourceStatus: 'Refunded', date: '2026-10-22' }
  const events = recentBillingActivity([{ id: 'one' }], [tx,
    { ...tx, id: 'original', cents: 16000 }, { ...tx, id: 'unknown', sourceStatus: undefined },
    { ...tx, id: 'cash', cashHistory: { kind: 'reversal' }, date: '2026-10-23' }])
  assert.equal(events.length, 2)
  assert.equal(events[0].kind, 'Cash reversal')
  assert.equal(events[0].cents, -16000)
  assert.equal(events[1].kind, 'Refund')
})

test('reviewed signed card history nets once, with an independent private actor', () => {
  const scope = { tenant:'school', account:'a', asOf:'2026-12-21' }
  const base = { charge:'i', source:'opus1', date:scope.asOf, method:'Credit Card', differentActor:true,
    payerId:null, settlementVerified:false, receiptEligible:false }
  const original = {...base,id:'x',sourceStatus:'Partially Refunded',evidence:'card_original',cents:1000}
  const reversal = {...base,id:'y',sourceStatus:'Successful',evidence:'card_reversal',originalId:'x',cents:-400}
  const charge = {...base,id:'z',sourceStatus:'Successful',evidence:'matched_successful_card',receiptEligible:true,cents:100}
  const read = (transactions, paid=700) => reviewedSourceBilling({...scope,name:'Test',students:[],invoiceCount:1,
    transactionCount:transactions.length,expectedBalance:0,invoices:[{id:'i',payerId:'owner',reference:'test',student:null,
      status:'Closed',due:scope.asOf,totalCents:paid,recordedPaidCents:paid,remainingCents:0}],transactions},scope)
  assert.equal(load('lib/contact-billing').transactionStatus(read([reversal,original,charge]).transactions[0]),'Partially refunded')
  assert.equal(read([reversal,original,charge]).transactions.filter(isReceipt).length,1)
  assert.equal(read([{...original,sourceStatus:'Refunded'},{...reversal,cents:-1000}],0).charges[0].paid,0)
  for (const patch of [{originalId:'z'},{settlementVerified:true},{payerId:'other'},{receiptEligible:true},
    {cents:-1000},{charge:'other'},{date:'2026-12-01'},{method:'Cash'}]) {
    assert.throws(()=>read([original,{...reversal,...patch},charge]))
  }
  assert.throws(()=>read([original],1000))
  assert.throws(()=>read([original,reversal,{...reversal,id:'second'}],200))
})

test('outstanding and partial filters include overdue debt without including drafts or unknown balances', () => {
  const { matchesInvoiceStatus, invoiceDisplayStatus } = load('lib/contact-billing')
  const today = '2026-12-21'
  const bill = {source:'opus1', sourceStatus:'Open', draft:false, due:'2026-12-10', paid:200, cents:500, balance:{verified:true,cents:300}}
  for (const status of ['Open','Overdue','Partial']) assert.equal(matchesInvoiceStatus(bill,status,today),true)
  assert.equal(matchesInvoiceStatus({...bill,due:'2027-01-01'},'Open',today),true)
  for (const patch of [{draft:true},{sourceStatus:'Voided'},{balance:undefined},{balance:{verified:true,cents:0}}]) {
    for (const status of ['Open','Partial']) assert.equal(matchesInvoiceStatus({...bill,...patch},status,today),false)
  }
  for (const totalUnavailable of [true,false]) {
    const closed = {...bill,sourceStatus:'Closed',paid:0,cents:0,totalUnavailable,balance:{verified:true,cents:0}}
    assert.equal(invoiceDisplayStatus(closed,today),'Closed')
    assert.equal(matchesInvoiceStatus(closed,'Paid',today),false)
    assert.equal(matchesInvoiceStatus({...closed,cents:200,paid:200,totalUnavailable:false},'Paid',today),true)
  }
})

test('reviewed invoice names do not become payers, student filters, or payment actors', () => {
  const { invoiceRecipient, invoiceStudents } = load('lib/contact-billing')
  const scope = {tenant:'school',account:'family',asOf:'2026-12-21'}
  const invoice = {id:'i',payerId:'p',reference:'#1',status:'Open',student:null,due:scope.asOf,
    totalCents:100,recordedPaidCents:0,remainingCents:100}
  const snapshot = {...scope,name:'Account',students:[],invoiceCount:1,transactionCount:0,
    expectedBalance:100,transactions:[],invoices:[invoice]}
  const read = fields => reviewedSourceBilling({...snapshot,invoices:[{...invoice,...fields}]},scope)
  const data = read({recipient:'Holder',studentNames:['A','B'],description:'Music'})
  const [charge] = data.charges
  assert.equal(invoiceRecipient(data,charge),'Holder')
  assert.equal(invoiceStudents(data,charge),'A, B')
  assert.equal(charge.description,'Music')
  assert.equal(charge.student,null)
  assert.equal(data.students.length,0)
  assert.equal(data.holders,undefined)
  assert.equal(data.canWrite,false)
  assert.equal(invoiceRecipient(data,read({}).charges[0]),'Unavailable')
  for (const fields of [{studentNames:['A','']},{recipient:42},{description:'bad\nfield'},{studentNames:'A'}]) assert.throws(()=>read(fields))
})

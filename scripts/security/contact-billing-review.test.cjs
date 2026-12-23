/* eslint-disable @typescript-eslint/no-require-imports -- Execute the actual local adapter with TypeScript. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const vm = require('node:vm')
const cache = new Map()
function load(file) {
  const resolved = path.resolve(__dirname, '../..', file)
  if (cache.has(resolved)) return cache.get(resolved)
  const exports = {}
  cache.set(resolved, exports)
  const source = fs.readFileSync(resolved + '.ts', 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  vm.runInNewContext(outputText, { exports, console, Date, Intl, crypto: globalThis.crypto, require: name => {
    if (name.startsWith('.')) return load(path.relative(path.resolve(__dirname, '../..'), path.resolve(path.dirname(resolved), name)))
    if (name.startsWith('@/')) return load(name.slice(2))
    return require(name)
  } })
  return exports
}
const { createContactBillingReview, applyContactBillingReview } = load('lib/academy/contact-billing-review')
const { createBillingReviewStore } = load('lib/academy/contact-billing-review-store')
const { createKimBillingSession } = load('lib/academy/kim-billing-session')

test('Kim schedules one linked change without altering current terms, sibling plans or invoice history', () => {
  const session = createKimBillingSession()
  const before = session.read()
  const plan = before.arrangements.find(p => p.subscriptionId === 'preview:sophie-piano')
  const [choice] = session.replacements(plan.id)
  assert.equal(choice.title, 'Piano')
  assert.equal(choice.duration, 60)
  assert.equal(choice.priceCents, 40000)
  assert.equal(choice.effectiveFrom, plan.nextInvoice.date)
  assert.notEqual(choice.subscriptionId, plan.subscriptionId)
  const { id, student, subscriptionId, payerId, methodId } = plan
  const action = { kind: 'migrate', id, student, subscriptionId, payerId, methodId, target: choice.subscriptionId,
    priceCents: choice.priceCents, effectiveFrom: choice.effectiveFrom }
  for (const patch of [{ id: 'missing' }, { student: 'preview:ethan' }, { subscriptionId: 'preview:sophie-voice' },
    { payerId: 'preview:riley-kim' }, { methodId: 'preview:riley-visa' }, { priceCents: 1 }, { effectiveFrom: '2026-12-01' },
    { target: session.replacements(before.arrangements.find(p => p.student === 'preview:ethan').id)[0].subscriptionId }]) {
    assert.throws(() => session.save({ ...action, ...patch }))
    assert.deepEqual(session.read(), before)
  }
  const after = session.save(action)
  const changed = after.arrangements.find(p => p.id === id)
  assert.deepEqual(changed.scheduledChange, choice)
  assert.equal(changed.nextInvoice.cents, choice.priceCents)
  assert.equal(changed.nextPayment.cents, choice.priceCents)
  const expected = createKimBillingSession().read()
  const item = expected.arrangements.find(p => p.id === id)
  item.scheduledChange = choice
  item.nextInvoice.cents = item.nextPayment.cents = choice.priceCents
  assert.deepEqual(after, expected)
  assert.equal(session.replacements(id).length, 0)
  assert.deepEqual(session.save(action), after)
  assert.throws(() => session.save({ ...action, priceCents: 0 }))
  assert.deepEqual(session.read(), after)
  assert.deepEqual(createKimBillingSession().read(), before)
})

test('Kim never reprices a different monthly cycle or a partial payment', t => {
  const plan = createKimBillingSession().read().arrangements.find(p => p.subscriptionId === 'preview:sophie-piano')
  const { id, student, subscriptionId, payerId, methodId } = plan
  const [choice] = createKimBillingSession().replacements(id)
  const action = { kind:'migrate', id, student, subscriptionId, payerId, methodId, target:choice.subscriptionId,
    priceCents:choice.priceCents, effectiveFrom:choice.effectiveFrom }
  const seed = t.mock.method(load('lib/academy/contact-billing-review'), 'createContactBillingReview')
  for (const patch of [
    { nextPayment:{...plan.nextPayment,date:'2026-12-10'} }, { nextPayment:{...plan.nextPayment,date:'2027-02-01'} },
    { nextInvoice:{...plan.nextInvoice,date:'2027-01-10'} }, { nextPayment:{...plan.nextPayment,date:'2027-01-32'} },
    { nextInvoice:{...plan.nextInvoice,cents:1} }, { nextPayment:{...plan.nextPayment,cents:1} },
    { nextInvoice:undefined }, { nextPayment:undefined }, { frequency:undefined },
  ]) {
    seed.mock.mockImplementation(() => {
      const data = createContactBillingReview()
      Object.assign(data.arrangements.find(item => item.id === id),patch)
      return data
    })
    const session = createKimBillingSession()
    const before = session.read()
    assert.equal(session.replacements(id).length,0)
    assert.throws(() => session.save(action))
    assert.deepEqual(session.read(),before)
  }
})

test('Kim rechecks funding and rejects competing migrations for the same plan', () => {
  const session = createKimBillingSession()
  const plan = session.read().arrangements.find(p => p.student === 'preview:ethan')
  const { id, student, subscriptionId, payerId, methodId } = plan
  const options = session.replacements(id)
  const next = options.find(p => p.title === 'Voice' && p.level === 2)
  const action = { kind: 'migrate', id, student, subscriptionId, payerId, methodId, target: next.subscriptionId,
    priceCents: next.priceCents, effectiveFrom: next.effectiveFrom }
  const other = session.read().paymentMethods.find(m => m.payerId !== payerId && !m.status)
  const reassigned = session.save({ kind: 'arrangement', id, payerId: other.payerId, methodId: other.id })
  assert.throws(() => session.save(action))
  assert.deepEqual(session.read(), reassigned)
  const current = { ...action, payerId: other.payerId, methodId: other.id }
  const after = session.save(current)
  const different = options.find(p => p.title === 'Piano')
  assert.throws(() => session.save({ ...current, target: different.subscriptionId, priceCents: different.priceCents }))
  assert.deepEqual(session.read(), after)
})

test('Kim discounts reduce one invoice once across payment methods without creating credit', () => {
  const { remaining, invoiceAmount } = load('lib/contact-billing')
  for (const method of ['Cash', 'Cheque', 'Bank transfer', 'Card']) {
    const session = createKimBillingSession()
    const bill = () => session.read().charges.find(c => c.id === 'review:nov')
    const invoice = bill().id
    const methodId = session.read().paymentMethods.find(m => m.payerId === bill().payerId).id
    const base = { id: 'discount', invoice, date: '2026-12-20', cents: 16000, discount: 2000 }
    const action = method === 'Card' ? { ...base, kind: 'payment', methodId, expected: 18000 }
      : { ...base, kind: 'record', method, student: null, payer: 'Sam Kim', reference: '', expected: 16000,
          allocations: [{ charge: invoice, cents: 16000 }] }
    const pay = event => method === 'Card' ? session.post(event) : session.save(event)
    for (const patch of [{ discount: -1 }, { discount: 18000 }, { expected: 1 }, { cents: 17000 }]) {
      assert.throws(() => pay({ ...action, ...patch }))
      assert.equal(remaining(bill()), 18000)
    }
    pay(action)
    pay(action)
    assert.throws(() => pay({ ...action, discount: 1000 }))
    assert.equal(invoiceAmount(bill()), 16000)
    assert.equal(bill().credit, 0)
    assert.equal(remaining(bill()), 0)
    if (method === 'Card') {
      assert.equal(session.refundable(invoice, base.id), 16000)
      session.post({ id: 'return', invoice, date: base.date, kind: 'refund', originalId: base.id, cents: 16000 })
      assert.equal(remaining(bill()), 16000)
    }
  }
})

test('Kim payer and card management stays local and retains refunds after card removal', () => {
  const session = createKimBillingSession()
  const before = session.read()
  const payer = {kind:'payer', id:'payer-test', firstName:'Test', lastName:'Kim', email:'', phone:'', birthday:''}
  assert.throws(() => session.save({...payer, id:before.students[0].id}))
  const added = session.save(payer)
  assert.deepEqual(added.holders, before.holders)
  assert.equal(added.additionalPayers[0].id, payer.id)
  assert.throws(() => session.save(payer))
  const card = {kind:'method', id:'card-test', payerId:payer.id, preset:'visa', cardholderName:'Test Kim', authorized:true}
  for (const patch of [{payerId:'unknown'}, {authorized:false}, {preset:'other'}]) {
    assert.throws(() => session.save({...card, ...patch}))
  }
  session.save(card)
  assert.throws(() => session.save({...card, id:'duplicate'}))
  const plan = before.arrangements[0]
  const assign = {kind:'arrangement', id:plan.id, payerId:payer.id, methodId:card.id}
  assert.throws(() => session.save({...assign, payerId:plan.payerId}))
  const changed = session.save(assign)
  assert.equal(changed.arrangements[0].payerId, payer.id)
  assert.deepEqual(changed.arrangements.slice(1), before.arrangements.slice(1))
  assert.deepEqual(changed.charges, before.charges)
  const remove = {kind:'remove-method', id:card.id}
  assert.throws(() => session.save(remove))
  session.save({...assign, payerId:plan.payerId, methodId:plan.methodId})
  const pay = {kind:'payment', id:'one-off', invoice:'review:nov', payerId:payer.id, methodId:card.id,
    cents:4000, date:'2026-12-20'}
  const receipt = session.post(pay).transactions[0]
  const removed = session.save(remove)
  assert.deepEqual(removed.paymentMethods, before.paymentMethods)
  assert.deepEqual(removed.transactions[0], receipt)
  assert.throws(() => session.save(remove))
  assert.throws(() => session.post({...pay, id:'stale'}))
  assert.equal(session.refundable(pay.invoice, receipt.id), 4000)
  const refund = session.post({kind:'refund', id:'return', originalId:receipt.id, invoice:pay.invoice,
    date:pay.date, cents:4000}).transactions[0]
  assert.equal(refund.payerId, payer.id)
  assert.equal(refund.method, receipt.method)
  assert.equal(session.refundable(pay.invoice, receipt.id), 0)
  assert.deepEqual(createKimBillingSession().read(), before)
})

test('one-time Kim card payer owns the payment and refund without changing billing assignments', () => {
  const session = createKimBillingSession()
  const before = session.read()
  const invoice = before.charges.find(c => c.id === 'review:nov')
  const sam = before.paymentMethods.find(m => m.payerId === invoice.payerId)
  const riley = before.paymentMethods.find(m => m.payerId !== invoice.payerId && !m.status)
  const payment = { kind:'payment', id:'alternate', invoice:invoice.id, payerId:riley.payerId,
    methodId:riley.id, cents:16000, expected:18000, discount:2000, date:'2026-12-20' }
  for (const patch of [{payerId:sam.payerId}, {methodId:sam.id}, {payerId:'unknown'}, {payerId:''}]) {
    assert.throws(() => session.post({...payment, ...patch}))
  }
  assert.deepEqual(session.read(), before)
  const paid = session.post(payment)
  assert.deepEqual(session.post(payment), paid)
  assert.throws(() => session.post({...payment, payerId:sam.payerId, methodId:sam.id}))
  assert.equal(paid.transactions[0].payerId, riley.payerId)
  assert.equal(paid.transactions[0].method, riley.label)
  assert.equal(session.refundable(invoice.id, payment.id), 16000)
  const returned = session.post({kind:'refund', id:'alternate-return', invoice:invoice.id,
    originalId:payment.id, date:payment.date, cents:16000})
  assert.equal(returned.transactions[0].payerId, riley.payerId)
  assert.equal(returned.transactions[0].method, riley.label)
  for (const state of [paid, returned]) {
    assert.equal(state.charges.find(c => c.id === invoice.id).payerId, sam.payerId)
    assert.deepEqual(state.arrangements, before.arrangements)
  }
})

test('Kim session isolates declines, retries, refunds and sibling plans and resets on recreation', () => {
  const { totals, transactionStatus, isReceipt } = load('lib/contact-billing')
  const session = createKimBillingSession()
  const start = session.read()
  assert.equal(session.refundable('review:sep','review:receipt:sep:cash'),0)
  assert.equal(session.refundable('review:sep','review:receipt:sep:card'),10000)
  const invoice = start.charges.find(c => c.id === 'review:nov')
  const method = start.paymentMethods.find(m => m.payerId === invoice.payerId)
  const other = start.paymentMethods.find(m => m.payerId !== invoice.payerId)
  const due = () => totals(session.read().charges, '2026-12-22').outstanding
  const payment = {kind:'payment',id:'retry',invoice:invoice.id,methodId:method.id,cents:18000,date:'2026-12-20'}
  assert.throws(()=>session.post({...payment,methodId:other.id}))
  const failed = session.post({...payment,kind:'decline',id:'decline'}).transactions[0]
  assert.equal(transactionStatus(failed),'Failed')
  assert.equal(isReceipt(failed),false)
  assert.equal(session.refundable(invoice.id,failed.id),0)
  assert.equal(due(),18000)
  session.post(payment)
  session.post(payment)
  assert.equal(due(),0)
  const refund = {kind:'refund',id:'return',invoice:invoice.id,originalId:payment.id,date:'2026-12-21',cents:4000}
  for (const patch of [{originalId:'decline'},{invoice:'review:oct'},{date:'2026-12-01'},{cents:-1}]) {
    assert.throws(()=>session.post({...refund,...patch}))
  }
  const returned = session.post(refund).transactions[0]
  assert.equal(transactionStatus(returned),'Partially refunded')
  assert.equal(returned.originalId,payment.id)
  assert.equal(session.refundable(invoice.id,payment.id),14000)
  assert.equal(session.refundable(invoice.id,returned.id),0)
  session.post(refund)
  assert.equal(due(),4000)
  assert.throws(()=>session.post({...refund,id:'over',cents:14001}))
  assert.equal(transactionStatus(session.post({...refund,id:'rest',cents:14000}).transactions[0]),'Refunded')
  assert.equal(session.refundable(invoice.id,payment.id),0)
  assert.equal(due(),18000)
  const plan = start.arrangements[0]
  const changed = session.save({kind:'arrangement',id:plan.id,payerId:other.payerId,methodId:other.id})
  assert.equal(changed.arrangements[0].methodId,other.id)
  assert.deepEqual(changed.arrangements.slice(1),start.arrangements.slice(1))
  changed.charges.length = 0
  assert.equal(due(),18000)
  assert.deepEqual(createKimBillingSession().read(),start)
})

function reviewStorage() {
  const values = new Map()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), values }
}

test('manual payment methods preserve receipt metadata, exact allocations and scoped persistence', () => {
  const storage = reviewStorage()
  const scope = { tenant: 'test:manual', account: 'test:account' }
  const store = createBillingReviewStore(storage, scope)
  const { paymentPreview } = load('lib/contact-billing')
  for (const method of ['Cash', 'Cheque', 'Bank transfer']) {
    const data = store.read()
    const preview = paymentPreview(data.charges, 'review:nov', 1000)
    const action = { kind: 'record', id: `test:${method}`, student: null, invoice: 'review:nov', cents: 1000,
      expected: preview.expected, method, date: '2026-12-01', payer: 'Sam Kim', reference: method === 'Cash' ? '' : 'REF-123',
      allocations: preview.allocations.filter(item => item.cents > 0) }
    const saved = store.save(action)
    assert.equal(saved.transactions[0].payer, 'Sam Kim')
    assert.equal(saved.transactions[0].method, method)
    assert.equal(saved.transactions[0].date, '2026-12-01')
    assert.equal(store.save(action).charges[0].paid, saved.charges[0].paid)
    assert.throws(() => store.save({ ...action, payer: 'Other' }), /different details/)
    assert.throws(() => store.save({ ...action, id: 'stale' }), /Billing changed/)
    const restored = createBillingReviewStore(storage, scope).read()
    assert.equal(restored.charges[0].paid, saved.charges[0].paid)
    assert.throws(() => applyContactBillingReview({ ...restored, balancesVerified: false }, { ...action, id: 'unverified' }))
  }
  assert.equal(store.read().charges[0].paid, 3000)
})

test('saved invoices, issue state, cash receipts and arrangements survive store recreation without crossing scope', () => {
  const storage = reviewStorage()
  const scope = { tenant: 'test:tenant', account: 'test:account' }
  const store = createBillingReviewStore(storage, scope)
  const initial = store.read()
  const invoice = { ...initial.charges[0], id: 'test:draft', draft: true, paid: 0,
    description: 'Test book', cents: 2500, detail: { lines: [{ description: 'Test book', quantity: 1, rate: 2500 }], fields: [], message: '' } }
  store.save({ ...invoice, kind: 'create' })
  assert.equal(createBillingReviewStore(storage, scope).read().charges[0].draft, true)
  store.save({ kind: 'issue', id: invoice.id })
  const issued = createBillingReviewStore(storage, scope).read()
  assert.equal(issued.charges[0].draft, false)
  const owed = issued.charges.reduce((sum, charge) => sum + (charge.draft ? 0 : charge.cents - charge.credit - charge.paid), 0)
  store.save({ kind: 'cash', id: 'test:receipt', student: null, cents: 1000, expected: owed })
  const arrangement = issued.arrangements[0]
  const method = issued.paymentMethods.find(item => item.id !== arrangement.methodId)
  store.save({ kind: 'arrangement', id: arrangement.id, payerId: method.payerId, methodId: method.id })
  const restored = createBillingReviewStore(storage, scope).read()
  assert.equal(restored.transactions.filter(item => item.id === 'test:receipt').reduce((sum, item) => sum + item.cents, 0), 1000)
  assert.equal(restored.arrangements[0].methodId, method.id)
  assert.equal(createBillingReviewStore(storage, { ...scope, tenant: 'other' }).read().charges.length, initial.charges.length)
  assert.equal(createBillingReviewStore(storage, { ...scope, account: 'other' }).read().charges.length, initial.charges.length)
})

test('local backend rechecks fresh balances and rejects conflicting retries, unknown scopes and read-only actions', () => {
  const data = createContactBillingReview()
  const action = { kind: 'cash', id: 'test:cash', student: null, cents: 1000, expected: 18000 }
  const paid = applyContactBillingReview(data, action)
  assert.equal(applyContactBillingReview(paid, action), paid)
  assert.throws(() => applyContactBillingReview(paid, { ...action, cents: 2000 }), /different details/)
  assert.throws(() => applyContactBillingReview(data, { ...action, student: 'unknown' }))
  assert.throws(() => applyContactBillingReview(data, { kind: 'issue', id: 'unknown' }))
  assert.throws(() => applyContactBillingReview({ ...data, canWrite: false }, action))
  assert.throws(() => applyContactBillingReview({ ...data, balancesVerified: false }, action))
  const storage = reviewStorage()
  const scope = { tenant: 'tenant', account: 'account' }
  const one = createBillingReviewStore(storage, scope), two = createBillingReviewStore(storage, scope)
  two.read()
  one.save(action)
  assert.throws(() => two.save({ ...action, id: 'test:second' }), /Billing changed/)
  assert.equal(two.read().transactions.filter(item => item.id === 'test:cash').length, 1)
})

test('storage failures or corrupt records never return simulated save success or overwrite history', () => {
  const data = createContactBillingReview()
  const scope = { tenant: 'tenant', account: 'account' }
  const failing = createBillingReviewStore({ getItem: () => null, setItem: () => { throw Error('Storage full') } }, scope)
  assert.throws(() => failing.save({ kind: 'issue', id: data.charges[0].id }), /Storage full/)
  for (const raw of ['broken', JSON.stringify({ version: 2 }), JSON.stringify({ version: 1, scope: { ...scope, tenant: 'other' }, data })]) {
    const corrupt = createBillingReviewStore({ getItem: () => raw, setItem: () => assert.fail('must not overwrite') }, scope)
    assert.throws(() => corrupt.read())
    assert.throws(() => corrupt.save({ kind: 'issue', id: data.charges[0].id }))
  }
})

test('invoice retries preserve content and reject reuse of an ID for a different charge', () => {
  const data = createContactBillingReview()
  const invoice = { ...data.charges[0], id: 'test:new', paid: 0, draft: true, kind: 'create' }
  const created = applyContactBillingReview(data, invoice)
  assert.equal(applyContactBillingReview(created, invoice), created)
  assert.throws(() => applyContactBillingReview(created, { ...invoice, payerId: data.holders[1].id }), /different details/)
  assert.throws(() => applyContactBillingReview(created, { ...invoice, due: '2026-12-31' }), /different details/)
})
test('populated billing review reuses seed identities and shows split payments and subscription methods', () => {
  const data = createContactBillingReview()
  assert.equal(data.charges.length, 4)
  assert.equal(data.transactions.filter(item => item.charge === 'review:sep').length, 2)
  assert.ok(data.holders.length > 1)
  assert.ok(data.arrangements.every(item => data.students.some(student => student.id === item.student)))
  assert.ok(data.arrangements.every(item => data.paymentMethods.some(method => method.id === item.methodId && method.payerId === item.payerId)))
})
test('local arrangement changes enforce payer ownership without changing original data', () => {
  const data = createContactBillingReview()
  const method = data.paymentMethods.find(item => item.payerId !== data.arrangements[0].payerId)
  const action = { kind: 'arrangement', id: data.arrangements[0].id, payerId: method.payerId, methodId: method.id }
  for (const status of ['Expired', 'Invalid']) {
    const paymentMethods = [{ ...method, status }]
    assert.throws(() => applyContactBillingReview({ ...data, paymentMethods }, action), /Choose a payer/)
  }
  assert.throws(() => applyContactBillingReview({ ...data, holders: [], additionalPayers: [] }, action), /Choose a payer/)
  const result = applyContactBillingReview(data, action)
  assert.equal(result.arrangements[0].payerId, method.payerId)
  assert.notEqual(data.arrangements[0].payerId, method.payerId)
  assert.throws(() => applyContactBillingReview(data, { ...action, payerId: 'foreign' }))
})
test('local cash payments are partial, retry safe and reject stale totals', () => {
  const data = createContactBillingReview()
  const action = { kind: 'cash', id: 'receipt', student: 'preview:sophie', cents: 5000, expected: 18000 }
  const result = applyContactBillingReview(data, action)
  assert.equal(result.charges[0].paid, 5000)
  assert.equal(applyContactBillingReview(result, action), result)
  assert.throws(() => applyContactBillingReview(result, { ...action, id: 'other' }))
})
test('restored billing keeps unavailable production data and explicitly gated local-only capabilities', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../components/contacts/ContactBilling.tsx'), 'utf8')
  for (const text of ['data.unavailable', 'data.canEditArrangements', 'data.canSelectPayer', 'Next invoice', 'Payment method', 'Message on invoice', 'drafts.invoice', 'formDrafts.manual']) assert.ok(source.includes(text), text)
  const route = fs.readFileSync(path.resolve(__dirname, '../../app/api/contacts/billing/route.ts'), 'utf8')
  assert.ok(!route.includes('canEditArrangements'))
  assert.ok(!route.includes('contact-billing-review'))
})
test('incoming manual-payment placement uses shared modal, contextual invoices and capability gates', () => {
  const panel = fs.readFileSync(path.resolve(__dirname, '../../components/contacts/ContactBilling.tsx'), 'utf8')
  const views = fs.readFileSync(path.resolve(__dirname, '../../components/contacts/BillingViews.tsx'), 'utf8')
  const modal = fs.readFileSync(path.resolve(__dirname, '../../components/contacts/RecordPayment.tsx'), 'utf8')
  assert.ok(!panel.includes('Pay now'))
  assert.ok(panel.includes('size="sm" variant="secondary"'))
  assert.ok(panel.includes('(openOnly || (data.canWrite && data.manualPayments)) && outstanding !== null'))
  assert.ok(views.includes('onClick={() => record(current.id)}'))
  assert.ok(views.includes('onClick={create}>Create invoice'))
  assert.ok(modal.includes("from '@/components/ui/Modal'"))
  assert.ok(modal.includes('drafts.manual'))
  assert.ok(views.includes('isReceipt(t)'))
})
test('invoice workspace uses a selectable split view with truthful payment totals', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../components/contacts/ContactInvoices.tsx'), 'utf8')
  for (const text of ['All statuses', 'aria-pressed={selected?.id === charge.id}', 'setSelectedId(charge.id)', 'Invoice total', 'Balance due', 'selected.cents - selected.credit - selected.paid', 'Invoice payments', "visible.find(charge => charge.id === selectedId) ?? visible[0]"]) assert.ok(source.includes(text), text)
  assert.ok(!source.includes('Disclosure'))
  assert.ok(source.includes('activeRowKey={selected?.id}'))
  assert.ok(!source.includes('getRowStyle='))
  assert.ok(!source.includes('density="comfortable"'))
  assert.ok(!source.includes('interaction.selected'))
  assert.ok(source.includes('className={styles.previewCanvas}'))
  assert.ok(source.includes('documentStyles.table'))
  assert.ok(!fs.readFileSync(path.resolve(__dirname, '../../components/contacts/ContactBilling.tsx'), 'utf8').includes('>Create invoice</Button>'))
  const file = path.resolve(__dirname, '../../components/contacts/ContactInvoices.tsx')
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  vm.runInNewContext(js, { exports, require: name => name === '@/lib/contact-billing' ? load('lib/contact-billing') : {} })
  const data = createContactBillingReview()
  const charge = data.charges[0]
  assert.equal(exports.invoiceStatus(charge, '2026-12-17'), 'Overdue')
  assert.equal(exports.invoiceStatus(charge, charge.due), 'Open')
  assert.equal(exports.invoiceStatus({ ...charge, paid: charge.cents }, '2026-12-17'), 'Paid')
  assert.equal(exports.invoiceStatus({ ...charge, draft: true }, '2026-12-17'), 'Draft')
  assert.equal(exports.invoiceStatus({ ...charge, paid: 1000 }, '2026-12-17'), 'Overdue')
})
test('overview activity merges dated invoices, charges and receipts newest first with a three-entry limit', () => {
  const { recentBillingActivity } = load('lib/contact-billing')
  const charge = (id, issuedOn, kind = 'invoice') => ({ id, issuedOn, kind, description: id, student: 'one', cents: 9000, credit: 0, paid: 0, draft: false, due: '2027-01-01' })
  const invoices = [charge('old', '2026-10-01'), charge('invoice', '2026-12-10'), charge('fee', '2026-12-12', 'charge'),
    { ...charge('draft', '2026-12-15'), draft: true }, charge('undated', undefined)]
  const receipt = { id: 'receipt', charge: 'invoice', cents: 1500, method: 'Cheque', date: '2026-12-13' }
  const activity = recentBillingActivity(invoices, [receipt, { ...receipt, charge: 'fee', cents: 2000 },
    { ...receipt, id: 'failed', receiptEligible: false, date: '2026-12-18' },
    { ...receipt, id: 'sibling', charge: 'other-account', date: '2026-12-19' }])
  assert.deepEqual(JSON.parse(JSON.stringify(activity.map(event => [event.kind, event.cents]))), [['Payment received', 3500], ['Charge', 9000], ['Invoice', 9000]])
  assert.equal(recentBillingActivity([], [receipt]).length, 0)
  assert.equal(recentBillingActivity([{ ...invoices[0], totalUnavailable: true }])[0].cents, null)
})

test('overview has two summary cards; arrangement rows reuse lesson details without duplicating the profile', () => {
  const component = name => fs.readFileSync(path.resolve(__dirname, `../../components/contacts/${name}.tsx`), 'utf8')
  const views = component('BillingViews')
  const billing = component('ContactBilling')
  const overview = views.slice(views.indexOf("if (tab === 'overview')"), views.indexOf("if (tab === 'transactions')"))
  assert.equal(overview.match(/<DenseSectionPanel title=/g)?.length, 2)
  for (const text of ['Next scheduled payment', 'title="Recent activity"', 'actions={pay}']) assert.ok(overview.includes(text), text)
  assert.doesNotMatch(views + billing, /SubscriptionCard|Recent invoices|Recent payments|<DenseSectionPanel title="Billing arrangements"/)
  for (const text of ['<LessonSummary part="identity"', '<LessonSummary part="details"', 'item.priceCents', 'item.frequency', 'item.payerId', 'item.methodId']) assert.ok(billing.includes(text), text)
  const summary = component('BillingFundingSummary')
  assert.doesNotMatch(summary, /FundingContactDetails|amountExpected|amountPaid|POST|PATCH/)
  for (const text of ['student_person_id', 'item.studentId === target.id', 'item.studentPersonId === target.person', 'coverageCap', 'coveragePercent', 'statusLabel']) assert.ok(summary.includes(text), text)
  const css = fs.readFileSync(path.resolve(__dirname, '../../components/contacts/Billing.module.css'), 'utf8')
  assert.ok(css.includes('.overview, .split { grid-template-columns: minmax(0, 1fr); }'))
})

test('one-off card choices are scoped to the payer; adding a payer never grants holder access', () => {
  const { paymentAssignment } = load('lib/contact-billing')
  const store = createBillingReviewStore(reviewStorage(), { tenant: 'local', account: 'cards' })
  const original = store.read()
  const first = original.charges[0]
  const assignment = original.arrangements[0]
  assert.equal(paymentAssignment(original, [first]).methodId, assignment.methodId)
  const other = { ...first, subscriptionId: original.arrangements[1].subscriptionId }
  assert.equal(paymentAssignment(original, [first, other]).mixed, true)
  assert.equal(paymentAssignment(original, [first, other]).methodId, undefined)
  assert.equal(paymentAssignment(original, [{ ...first, subscriptionId: undefined }]).methodId, undefined)
  const added = store.save({ kind:'payer', id:'new', firstName:'Test', lastName:'Payer', email:'test@example.invalid', phone:'555', birthday:'1982-01-01' })
  assert.equal(added.additionalPayers[0].birthday, '1982-01-01')
  assert.equal(added.holders.length, original.holders.length)
  const card = { kind:'method', id:'card', payerId:'new', cardholderName:'Test Payer', preset:'visa', authorized:true }
  assert.throws(() => store.save({ ...card, authorized:false }))
  assert.throws(() => store.save({ ...card, payerId:'unknown' }))
  assert.throws(() => store.save({ kind:'remove-method',id:assignment.methodId }))
  const next = store.save(card)
  assert.equal(paymentAssignment(next,[first]).methodId, assignment.methodId)
  assert.throws(() => store.save({ kind:'arrangement',id:assignment.id, payerId:assignment.payerId, methodId:'card' }))
  assert.equal(paymentAssignment(store.save({kind:'arrangement',id:assignment.id,payerId:'new',methodId:'card'}),[first]).methodId, 'card')
  assert.throws(() => store.save({kind:'charge-card'}))
  assert.equal(store.read().transactions.length, original.transactions.length)
})

test('retail uses one invoice, consumes an inclusion once and keeps guest receipts and pickup separate', () => {
  const { saleDue } = load('lib/contact-billing')
  const store = createBillingReviewStore(reviewStorage(), { tenant:'local', account:'sales' })
  const start = store.read()
  const sale = { kind:'sale', id:'book', student:'preview:sophie', payerId:start.holders[0].id, quantities:[2,0,0,0,0], expected:2500, due:'2026-12-01' }
  const result = store.save(sale)
  const order = result.orders[0]
  assert.equal(order.lines[0].included,true)
  assert.equal(saleDue(result,order),2500)
  assert.equal(store.save(sale).products[0].stock,start.products[0].stock-2)
  assert.throws(() => store.save({ ...sale, id:'repeat' }))
  assert.throws(() => store.save({ ...sale, id:'stock', quantities:[100,0,0,0,0] }))
  const pay = { kind:'record',id:'p1',date:'2026-12-01',student:sale.student,invoice:order.invoice,cents:1000,expected:2500,method:'Cash',payer:'Test',reference:'',allocations:[{charge:order.invoice,cents:1000}] }
  assert.equal(saleDue(store.save(pay),order),1500)
  assert.throws(() => store.save({kind:'collect-order',orderId:order.id}))
  const paid = store.save({...pay,id:'p2',expected:1500,cents:1500,allocations:[{charge:order.invoice,cents:1500}]})
  assert.equal(paid.orders[0].collected,false)
  assert.equal(store.save({kind:'collect-order',orderId:order.id}).orders[0].collected,true)
  const guest = store.save({...sale,student:null,guest:'Guest',id:'guest',quantities:[0,0,1,0,0],expected:3000})
  const settled = store.save({...pay,kind:'guest-payment',orderId:'guest',student:null,invoice:'guest',id:'p3',cents:3000,expected:3000,allocations:[{charge:'guest',cents:3000}]})
  assert.equal(saleDue(settled,settled.orders[0]),0)
  assert.equal(guest.charges.length,paid.charges.length)
  assert.equal(settled.transactions.length,paid.transactions.length)
})

test('issued invoice fields append without changing totals or accepting stale, draft or source writes', () => {
  const scope = {tenant:'local',account:'invoice-fields'}
  const storage = reviewStorage()
  const store = createBillingReviewStore(storage,scope)
  const before = store.read()
  const item = before.charges[0]
  const add = { kind:'append-field',id:item.id,expected:0,label:'PO',value:'1127' }
  const saved = store.save(add)
  assert.equal(saved.charges[0].paid,item.paid)
  assert.equal(saved.charges[0].cents,item.cents)
  assert.equal(saved.charges[0].detail.fields[0].value,'1127')
  assert.equal(store.save(add).charges[0].detail.fields.length,1)
  assert.throws(()=>store.save({...add,value:'other'}))
  assert.throws(()=>store.save({...add,expected:1,label:' '}))
  for(const patch of [{draft:true},{source:'opus1'}]) assert.throws(()=>applyContactBillingReview({...before,charges:[{...item,...patch}]},add))
  assert.throws(()=>applyContactBillingReview({...before,canWrite:false},add))
  assert.equal(createBillingReviewStore(storage,scope).read().charges[0].detail.fields.length,1)
  assert.equal(load('lib/contact-billing').recentBillingActivity(before.charges,[])[0].invoiceId,item.id)
})

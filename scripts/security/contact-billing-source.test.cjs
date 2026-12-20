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
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } })
  vm.runInNewContext(outputText, { exports, require: name => load(path.posix.join(path.posix.dirname(file), name)) })
  return exports
}
const { createSourceBillingReview } = load('lib/academy/contact-billing-source-review')
const { remaining, totals, isReceipt, invoiceAmount } = load('lib/contact-billing')
const { readOnlySourceBilling } = load('lib/contact-billing-source')
test('two distinct $52.50 card payments do not establish a $105 invoice remaining balance', () => {
  const data = createSourceBillingReview()
  const split = data.charges[0]
  assert.equal(split.cents, 10500)
  assert.equal(split.paid, 10500)
  const payments = data.transactions.filter(t => t.charge === split.id && isReceipt(t))
  assert.equal(payments.length, 2)
  assert.notEqual(payments[0].id, payments[1].id)
  assert.equal(payments[0].cents, 5250)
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
test('billing writes are opt-in on the server, not enabled by owner role alone', () => {
  const route = fs.readFileSync(path.resolve(__dirname, '../../app/api/contacts/billing/route.ts'), 'utf8')
  assert.ok(route.includes("owner && process.env.CONTACT_BILLING_WRITES_ENABLED === '1'"))
  assert.ok(route.indexOf('if (write && !canWrite)') < route.indexOf('supabaseAdmin.rpc'))
})
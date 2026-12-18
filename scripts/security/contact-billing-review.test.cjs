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
  for (const text of ['data.unavailable', 'data.canEditArrangements', 'data.canSelectPayer', 'Next invoice', 'View all', 'Payment method', 'Message on invoice', 'drafts.invoice', 'drafts.payment']) assert.ok(source.includes(text), text)
  const route = fs.readFileSync(path.resolve(__dirname, '../../app/api/contacts/billing/route.ts'), 'utf8')
  assert.ok(!route.includes('canEditArrangements'))
  assert.ok(!route.includes('contact-billing-review'))
})
test('invoice workspace uses a selectable split view with truthful payment totals', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../components/contacts/ContactInvoices.tsx'), 'utf8')
  for (const text of ['All statuses', 'aria-pressed={selected?.id === charge.id}', 'setSelectedId(charge.id)', 'Invoice total', 'Balance due', 'selected.cents - selected.credit - selected.paid', 'Invoice payments', "visible.find(charge => charge.id === selectedId) ?? visible[0]"]) assert.ok(source.includes(text), text)
  assert.ok(!source.includes('Disclosure'))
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
/* eslint-disable @typescript-eslint/no-require-imports -- Offline billing control contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')
const source = file => fs.readFileSync(path.join(root, file), 'utf8')

test('primary billing payment actions share the primary variant and default size', () => {
  const panel = source('components/contacts/ContactBilling.tsx')
  const views = source('components/contacts/BillingViews.tsx')
  assert.match(panel, /const pay = \(openOnly \|\| \(data\.canWrite[\s\S]*<Button disabled=\{busy\} onClick=\{\(\) => record\(\)\}/)
  assert.doesNotMatch(panel, /const pay = \(openOnly \|\| \(data\.canWrite[\s\S]{0,120}variant="secondary"/)
  assert.doesNotMatch(views, /<Button variant="secondary" size="sm" disabled=\{busy\} onClick=\{\(\) => record\(current\.id\)\}/)
  assert.doesNotMatch(views, /<Button size="sm" disabled=\{busy\} onClick=\{\(\) => record\(transactionInvoice\)\}/)
  assert.match(views, /<Button disabled=\{busy\} onClick=\{create\}>Create invoice<\/Button>/)
})

test('billing filters use labelled toolbar controls on the shared surface', () => {
  const views = source('components/contacts/BillingViews.tsx')
  const select = source('components/ui/Select.tsx')
  assert.match(views, /controlSize="toolbar" label="Status" aria-label="Invoice status"/)
  assert.match(select, /controlSize === 'toolbar'[\s\S]*background: colors\.surface/)
  assert.doesNotMatch(select, /background: undefined/)
})

test('payment history and Transactions show only customer amounts', () => {
  const views = source('components/contacts/BillingViews.tsx')
  const billing = source('lib/contact-billing.ts')
  assert.match(billing, /surchargeCents\?: number \| null/)
  assert.doesNotMatch(views, /surchargeCents|Processing fee not reported/)
  assert.match(views, /header:'Amount'.*render:p => money\(p\.cents\)/)
  assert.doesNotMatch(views, /Cash return unverified|Reverses #|Reversed · #|Amount applied/)
  assert.match(views, /Cash payment reversed/)
  assert.match(views, /transactions\?\.filter\(t => t\.charge === current\.id\)\.map/)
})

test('payers and plans keeps tables distinct and offers a funding route', () => {
  const panel = source('components/contacts/ContactBilling.tsx')
  const payers = source('components/contacts/BillingPayers.tsx')
  const funding = source('components/contacts/BillingFundingSummary.tsx')
  assert.match(panel, />Edit subscription<\/Button>/)
  assert.doesNotMatch(panel, />Edit<\/Button>/)
  assert.match(panel, /style=\{\{ gap: spacing\['3xl'\] \}\}/)
  assert.match(payers, /<section style=\{\{ display: 'grid', gap: spacing\.lg, minWidth: 0 \}\}>/)
  assert.match(funding, /<section style=\{\{ display: 'grid', gap: spacing\.lg, minWidth: 0 \}\}>/)
  assert.match(funding, /View funding program/)
  assert.match(panel, /onView=\{onViewFunding\}/)
  assert.match(source('components/contacts/LiveContactPanel.tsx'), /onViewFunding=\{\(\) => \{ setBillingOpen\(false\); setSection\('funding'\)/)
})

test('Transactions keeps seven separate columns on tablets and desktops', () => {
  const views = source('components/contacts/BillingViews.tsx')
  const table = views.slice(views.indexOf('ariaLabel="Transactions"'), views.indexOf('...refunds ?'))
  assert.ok(views.includes("const compactTransactions = useMediaQuery('(max-width: 560px)')"))
  assert.doesNotMatch(table, /narrow/)
  assert.ok(table.includes("minDesktopWidth={compactTransactions ? '100%' : undefined}"))
  assert.deepEqual([...table.matchAll(/header:(?:compactTransactions \? 'Payment' : )?'([^']+)'/g)].map(match => match[1]),
    ['Date', 'Invoice', 'Student', 'Method', 'Status', 'Transaction ID', 'Amount'])
})

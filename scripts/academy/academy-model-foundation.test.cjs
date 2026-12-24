/* eslint-disable @typescript-eslint/no-require-imports -- Offline domain verification. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '../..')
function load(file) {
  const exports = {}
  const requireLocal = name => {
    if (!name.startsWith('.') && !name.startsWith('@/')) return require(name)
    const base = name.startsWith('@/') ? path.join(root, name.slice(2)) : path.resolve(path.dirname(file), name)
    return load(['.ts', '.tsx'].map(ext => base + ext).find(candidate => fs.existsSync(candidate)))
  }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: requireLocal, Response, URL, crypto: require('node:crypto').webcrypto })
  return exports
}
const lib = name => load(path.join(root, `lib/academy/${name}.ts`))
const { createDemoWorkspace } = lib('odeon-demo-workspace')
const { betaLessonOccurrences } = lib('beta-academy-calendar')
const { expandPreviewCalendar } = lib('academy-makeup-preview')
const { changeSessionOccurrence, markParticipantAttendance, detachParticipantOccurrence } = lib('academy-session')
const { reviseSubscription, subscriptionTermsOn, subscriptionScheduledOn } = lib('academy-subscription-history')
const { recordPaymentAttempt, recordPaymentRefund } = lib('academy-payment-ledger')
const { upgradeAcademyModel } = lib('academy-model-upgrade')
const { applyFamilyAction, createFamilyPreview, invoiceLineRange, invoiceReplacementSnapshot, quoteFlexibleInvoice } = lib('academy-family-preview')
const plain = value => JSON.parse(JSON.stringify(value))
function coverageFixture() {
  const data = createFamilyPreview()
  const source = data.invoices[0]
  source.paidMinor = 500
  source.lines[0].period = '2026-11'
  const request = { kind: 'flexible-invoice', accountId: source.accountId, id: 'new', requestKey: 'retry', payerId: source.payerId,
    date: '2026-10-31', due: '2026-12-15', proration: 'calendar-days', replacementInvoiceIds: [source.id],
    selections: [{ subscriptionId: source.lines[0].enrollmentId, ranges: [{ start: '2026-11-01', end: '2026-12-01' }] }] }
  return { data, source, request }
}

test('coverage requires an explicit month or a complete consistent service range', () => {
  const { source } = coverageFixture()
  const dates = { serviceStart: '2026-11-08', serviceEnd: '2026-12-01' }
  for (const line of [{}, { period: '2026-11', serviceStart: dates.serviceStart }, { ...dates, period: '2026-10' },
    { ...dates, serviceEnd: '2026-11-08' }, { ...dates, serviceStart: '2026-11-31' }]) {
    assert.throws(() => invoiceLineRange(source, line))
  }
  assert.deepEqual(plain(invoiceLineRange(source, dates)), { start: '2026-11-08', end: '2026-12-01' })
})

test('replacement and retry preserve partial payment, siblings and other accounts with colliding references', () => {
  const { data, source, request } = coverageFixture()
  const foreign = { ...source, accountId: 'preview:alex-account' }
  data.invoices.push(foreign)
  data.billingDrafts = ['elsewhere', 'mine'].map(id => ({ id, accountId: foreign.accountId, selections: request.selections, expiresAt: '2099-01-01T00:00:00Z' }))
  request.reservationId = 'mine'
  request.expectedReplacement = invoiceReplacementSnapshot(data, request)
  assert.equal(quoteFlexibleInvoice(data, request).conflicts.length, 0)
  const result = applyFamilyAction(data, request)
  assert.equal(result.invoices.at(-1).paidMinor, 500)
  assert.equal(result.invoices.at(-1).lines[0].unitMinor, source.lines[0].unitMinor)
  assert.deepEqual(plain(result.invoices.slice(1, -1)), plain(data.invoices.slice(1)))
  assert.deepEqual(plain(result.billingDrafts), plain(data.billingDrafts))
  assert.equal(applyFamilyAction(result, request), result)
  assert.throws(() => applyFamilyAction(result, { ...request, id: 'changed' }))
  source.paidMinor++
  assert.throws(() => applyFamilyAction(data, request), /payment changed/)
})

test('adjacent periods remain separate and replacement checks unselected sibling lines', () => {
  const { data, source, request } = coverageFixture()
  data.invoices.push({ ...source, id: 'prior', status: 'Paid', lines: [{ ...source.lines[0], period: '2026-10' }] })
  const sibling = { ...data.invoices[1].lines[0], period: '2026-12' }
  source.lines.push(sibling)
  const quote = quoteFlexibleInvoice(data, request)
  assert.equal(quote.conflicts.length, 0)
  assert.equal(quote.invoice.lines[1].studentId, sibling.studentId)
  sibling.studentId = source.lines[0].studentId
  assert.throws(() => quoteFlexibleInvoice(data, request), /student/)
})

test('replacement blocks duplicate service coverage, wrong student and same-ID reservations', () => {
  const { data, source, request } = coverageFixture()
  const line = source.lines[0]
  source.lines.push({ ...line })
  assert.throws(() => quoteFlexibleInvoice(data, request))
  source.lines.pop()
  source.lines = [{ ...line, studentId: 'preview:ethan' }]
  assert.throws(() => quoteFlexibleInvoice(data, request))
  source.lines = [line]
  data.billingDrafts = [{ id: source.id, accountId: source.accountId, selections: request.selections, expiresAt: '2099-01-01T00:00:00Z' }]
  assert.equal(quoteFlexibleInvoice(data, request).conflicts.length, 1)
})
const shared = data => betaLessonOccurrences(data).find(item => item.studentIds.length > 1)
const context = (id, effectiveFrom) => ({ id, effectiveFrom, recordedAt: '2026-11-14T12:00:00Z', actor: 'staff:test', reason: 'Explicit test change' })

test('shared occurrence occupies one calendar block with a roster, including future recurrence', () => {
  const data = createDemoWorkspace().data
  const block = shared(data)
  assert.ok(block)
  assert.equal(block.studentIds.length, block.participantLessonIds.length)
  assert.equal(betaLessonOccurrences(data).length, new Set(data.lessons.map(item => item.occurrenceId)).size)
  assert.ok(shared(expandPreviewCalendar(data, '2026-11-21')))
  assert.ok(betaLessonOccurrences(expandPreviewCalendar(data, '2026-11-21')).some(item => item.date === '2026-11-21' && item.studentIds.length > 1))
})

test('whole-session move and cancellation reach all participants, preserving other bookings', () => {
  const data = createDemoWorkspace().data, block = shared(data)
  const next = changeSessionOccurrence(data, block.id, { date: '2026-11-21', time: '11:00', teacher: 'Substitute teacher' })
  const participants = next.lessons.filter(item => item.occurrenceId === block.id)
  assert.ok(participants.every(item => item.date === '2026-11-21' && item.time === '11:00'))
  assert.deepEqual(plain(next.lessons.filter(item => item.occurrenceId !== block.id)), plain(data.lessons.filter(item => item.occurrenceId !== block.id)))
  assert.ok(changeSessionOccurrence(next, block.id, { status: 'Cancelled' }).lessons.filter(item => item.occurrenceId === block.id).every(item => item.status === 'Cancelled'))
})

test('participant attendance does not alter session occupancy or grant makeup credits', () => {
  const data = createDemoWorkspace().data, block = shared(data), id = block.participantLessonIds[0]
  for (const outcome of ['Present', 'No-show', 'Excused absence']) {
    const next = markParticipantAttendance(data, id, outcome)
    assert.equal(next.lessons.find(item => item.id === id).attendance, outcome)
    assert.equal(next.lessons.find(item => item.id === block.participantLessonIds[1]).attendance, undefined)
    assert.equal(betaLessonOccurrences(next).find(item => item.id === block.id).status, 'Scheduled')
  }
  assert.throws(() => markParticipantAttendance(data, id, 'Absent'), /outcome/)
  const detached = detachParticipantOccurrence(data.lessons.find(item => item.id === id))
  assert.notEqual(detached.occurrenceId, block.id)
})

test('history retains terms across hold, resume and end dates independently of payment', () => {
  let enrollment = createDemoWorkspace().data.students[0].enrollments[0]
  const before = enrollment.amountMinor
  enrollment = reviseSubscription(enrollment, { amountMinor: 5100 }, context('price', '2026-11-01'))
  enrollment = reviseSubscription(enrollment, { lifecycle: 'frozen' }, context('hold', '2026-11-08'))
  enrollment = reviseSubscription(enrollment, { lifecycle: undefined, autopay: false }, context('resume', '2026-11-15'))
  enrollment = reviseSubscription(enrollment, { end: '2026-11-23' }, context('end', '2026-11-16'))
  assert.equal(subscriptionTermsOn(enrollment, '2026-10-01').amountMinor, before)
  assert.equal(subscriptionTermsOn(enrollment, '2026-11-02').amountMinor, 5100)
  assert.equal(subscriptionScheduledOn(enrollment, '2026-11-09'), false)
  assert.equal(subscriptionScheduledOn(enrollment, '2026-11-16'), true)
  assert.equal(subscriptionScheduledOn(enrollment, '2026-11-23'), false)
  assert.throws(() => reviseSubscription(enrollment, {}, context('backdate', '2026-11-01')), /backdated/)
})

function openInvoice() {
  const data = createDemoWorkspace().data
  const invoice = { ...data.invoices[0], id: 'test:open', status: 'Open', paidMinor: 0, lines: [{ ...data.invoices[0].lines[0], quantity: 1, unitMinor: 10000 }] }
  return { data: { ...data, invoices: [...data.invoices, invoice] }, invoice }
}
const attempt = (invoice, overrides = {}) => ({ id: 'attempt:1', invoiceId: invoice.id, accountId: invoice.accountId, payerId: invoice.payerId, amountMinor: 4000, outcome: 'succeeded', recordedAt: '2026-11-14T12:00:00Z', method: 'Simulated card', ...overrides })

test('failed attempts, partial settlement and retries never duplicate invoice obligations', () => {
  const { data, invoice } = openInvoice()
  const failed = recordPaymentAttempt(data, attempt(invoice, { outcome: 'failed', reason: 'Declined' }))
  assert.deepEqual(plain(failed.invoices), plain(data.invoices))
  assert.equal(failed.payments.length, 0)
  const partial = recordPaymentAttempt(failed, attempt(invoice, { id: 'attempt:2' }))
  assert.equal(partial.invoices.at(-1).paidMinor, 4000)
  assert.equal(recordPaymentAttempt(partial, attempt(invoice, { id: 'attempt:2' })), partial)
  const paid = recordPaymentAttempt(partial, attempt(invoice, { id: 'attempt:3', amountMinor: 6000 }))
  assert.equal(paid.invoices.at(-1).status, 'Paid')
  assert.equal(paid.invoices.length, data.invoices.length)
  assert.equal(paid.payments.length, 2)
  assert.throws(() => recordPaymentAttempt(partial, attempt(invoice, { id: 'attempt:2', amountMinor: 5000 })), /different/)
  assert.throws(() => recordPaymentAttempt(partial, attempt(invoice, { id: 'attempt:4', amountMinor: 7000 })), /amount/)
})

test('refunds reference successful allocations and cannot exceed them', () => {
  const { data, invoice } = openInvoice()
  const paid = recordPaymentAttempt(data, attempt(invoice))
  const refund = { id: 'refund:1', paymentId: paid.payments[0].id, invoiceId: invoice.id, amountMinor: 2000, reason: 'Approved refund', recordedAt: '2026-11-14T13:00:00Z' }
  const next = recordPaymentRefund(paid, refund)
  assert.equal(recordPaymentRefund(next, refund), next)
  assert.throws(() => recordPaymentRefund(next, { ...refund, id: 'refund:2', amountMinor: 3000 }), /allocation/)
})

test('existing family payment actions populate the ledger and preserve account boundaries', () => {
  const { data, invoice } = openInvoice()
  const card = data.cards.find(item => item.accountId === invoice.accountId)
  const next = applyFamilyAction(data, { kind: 'pay-invoice', accountId: invoice.accountId, invoiceId: invoice.id, payerId: card.payerId, cardId: card.id })
  assert.equal(next.payments.length, 1)
  assert.equal(next.invoices.at(-1).paidMinor, 10000)
  const refunded = applyFamilyAction(next, { kind: 'refund-invoice', accountId: invoice.accountId, invoiceId: invoice.id, reason: 'Approved' })
  assert.equal(refunded.paymentRefunds.length, 1)
  assert.throws(() => applyFamilyAction(data, { kind: 'payment-attempt', accountId: invoice.accountId, attempt: attempt(invoice, { accountId: 'wrong' }) }), /account payer/)
})

test('additive model migration preserves tester work and does not infer group identity', () => {
  const data = createDemoWorkspace().data
  const old = { ...data, modelVersion: undefined, lessons: data.lessons.map(item => { const lesson = { ...item }; delete lesson.occurrenceId; return lesson }) }
  const next = upgradeAcademyModel(old)
  assert.equal(next.modelVersion, 3)
  assert.deepEqual(plain(next.lessons), plain(old.lessons))
  assert.deepEqual(plain(next.invoices), plain(old.invoices))
  assert.equal(upgradeAcademyModel(next), next)
})

test('family participant-only projection detaches without changing classmates', () => {
  const data = createDemoWorkspace().data, block = shared(data), id = block.participantLessonIds[0]
  const { projectFamilyMoves } = lib('family-reschedule')
  const next = projectFamilyMoves(data, { items: [], absences: [] }, { [id]: { date: '2026-11-21', time: '13:00', teacher: 'Substitute', program: block.program } }).data
  assert.equal(next.lessons.find(item => item.id === block.participantLessonIds[1]).date, block.date)
  assert.notEqual(next.lessons.find(item => item.id === id).occurrenceId, block.id)
  assert.doesNotThrow(() => betaLessonOccurrences(next))
})

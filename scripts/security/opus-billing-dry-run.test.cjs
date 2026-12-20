/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS tests for the offline CLI. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { reconcile } = require('../opus-billing-dry-run.cjs');

const ih = 'Invoice,Invoice Primary Staff ID,Invoice Primary Staff Name,Client Id 1,Client Name 1,Client 1 current staff 1,Client 1 current staff 2,Client 1 current staff 3,Client Id 2,Client Name 2,Client 2 current staff 1,Client 2 current staff 2,Client 2 current staff 3,Client Id 3,Client Name 3,Client 3 current staff 1,Client 3 current staff 2,Client 3 current staff 3,Identifier,Payer,Payer Email,Payer Information,Taxes Due,Total Due,Discounts,Due Date,Closed Date,Description,Location,Status,Last Attempt Error,Subscription ID 1,Subscription 1 Primary Staff ID,Subscription 1 Primary Staff Name,Subscription 1 Primary Staff Employee ID,Subscription ID 2,Subscription 2 Primary Staff ID,Subscription 2 Primary Staff Name,Subscription 2 Primary Staff Employee ID,Subscription ID 3,Subscription 2 Primary Staff ID,Subscription 3 Primary Staff Name,Subscription 3 Primary Staff Employee ID,Service 1,Service 2,Service 3,Tag 1,Tag 2,Tag 3,Tag 4,Tag 5,Tag 6,Tag 7,Tag 8,Tag 9,Tag 10';
const th = 'Id,Invoice Id,Due Date,Description,Payer ID,Payer Name,Payer Email,Payer Phone,Payer Zip Code,Date posted,Date funded,Payment Type,Brand,Last 4,Amount,Surcharge,Status,Location,Service 1,Service 2,Service 3,Tag 1,Tag 2,Tag 3,Tag 4,Tag 5,Tag 6,Tag 7,Tag 8,Tag 9,Tag 10';
const thNoSurcharge = th.replace(',Surcharge', '');
const csv = (header, rows) => '\uFEFF' + header + '\r\n' + rows.map(row => header.split(',').map(h =>
  '"' + String(Object.hasOwn(row, h) ? row[h] : '').replaceAll('"', '""') + '"').join(',')).join('\r\n');
const invoice = { Invoice: 'INV_REDACTED', Status: 'Closed', 'Client Id 1': 'STUDENT_REDACTED',
  'Total Due': '$105.00', 'Taxes Due': '$0.00', Discounts: '$0.00' };
const pay = { 'Invoice Id': 'INV_REDACTED', 'Payer ID': 'PAYER_FIXTURE', 'Payer Email': 'private@example.invalid',
  'Last 4': '1111', 'Payment Type': 'Credit Card', Amount: '$52.50', Status: 'Successful',
  'Date posted': '12/1/2026 12:00:00 AM', 'Date funded': '12/3/2026 12:00:00 AM',
  Description: 'Lesson, "piano"\nsynthetic' };
const go = (tx, inv = [invoice], tenant = 'school-a') =>
  reconcile(csv(ih, inv), csv(th, tx), { tenant });

test('reconciles the redacted split without pretending the total is a balance', () => {
  const result = go([{ ...pay, Id: 'TX1' }, { ...pay, Id: 'TX2' }]);
  assert.equal(result.summary.repeatedUnmappedHeaders, true);
  assert.equal(result.summary.openingBalances, 'blocked');
  assert.equal(result.summary.writes, 0);
  assert.equal(result.summary.matchedSuccessfulCards, 2);
  assert.equal(result.payments.reduce((sum, p) => sum + p.amountCents, 0), 10500);
  assert.equal(result.invoices[0].totalDueCents, 10500);
  assert.equal(result.payments[0].surchargeCents, null);
  assert.notEqual(result.payments[0].postedDate, result.payments[0].fundedDate);
  assert.notEqual(result.payments[0].sourceKey.join(), result.payments[1].sourceKey.join());
  assert.notDeepEqual(result.payments[0].sourceKey, go([{ ...pay, Id: 'TX1' }], [invoice], 'school-b').payments[0].sourceKey);
  assert.doesNotMatch(JSON.stringify(result), /private@example|1111|piano/);
});

test('accepts a missing Surcharge column as unknown without inventing zero', () => {
  const r = reconcile(csv(ih, [invoice]), csv(thNoSurcharge, [{ ...pay, Id: 'TX1' }]), { tenant: 'school-a' });
  assert.equal(r.payments[0].surchargeCents, null);
  assert.deepEqual(r.summary.surcharge, { column: 'missing', reportedRows: 0, unknownRows: 0, totalCents: 0 });
  assert.deepEqual(r.summary.issues, {});
});

test('keeps a reported surcharge with the payment and out of the customer amount', () => {
  const r = go([{ ...pay, Id: 'TX1', Surcharge: '$3.00' }]);
  assert.equal(r.payments[0].amountCents, 5250);
  assert.equal(r.payments[0].surchargeCents, 300);
  assert.deepEqual(r.summary.surcharge, { column: 'reported', reportedRows: 1, unknownRows: 0, totalCents: 300 });
  assert.deepEqual(r.summary.issues, {});
});

test('keeps a blank reported surcharge unknown and flags a surcharge larger than the payment', () => {
  const blank = go([{ ...pay, Id: 'TX1', Surcharge: '' }]);
  assert.equal(blank.payments[0].surchargeCents, null);
  assert.deepEqual(blank.summary.surcharge, { column: 'reported', reportedRows: 0, unknownRows: 1, totalCents: 0 });
  assert.deepEqual(blank.summary.issues, {});
  const invalid = go([{ ...pay, Id: 'TX1', Surcharge: '$60.00' }]);
  assert.equal(invalid.payments[0].disposition, 'hold');
  assert.equal(invalid.summary.matchedSuccessfulCards, 0);
  assert.equal(invalid.summary.issues.surcharge_exceeds_payment, 1);
});

test('flags payments that exceed a known invoice total before balances can import', () => {
  const r = go([{ ...pay, Id: 'TX1', Amount: '$60.00' }, { ...pay, Id: 'TX2', Amount: '$60.00' }]);
  assert.equal(r.summary.issues.payments_exceed_invoice_total, 1);
});

test('failed attempts, pending and refund entries, unverified methods and missing payer cannot become receipts', () => {
  const r = go([
    { ...pay, Id: '1', Status: 'Failed' },
    { ...pay, Id: '2', Status: 'Processing', 'Payment Type': 'ACH' },
    { ...pay, Id: '3', 'Payment Type': 'PPL' },
    { ...pay, Id: '4', 'Payer ID': '' },
    { ...pay, Id: '5', Status: 'Partially Refunded' },
    { ...pay, Id: '6', Status: 'Unknown' },
    { ...pay, Id: '7', 'Payment Type': 'Unknown' },
    { ...pay, Id: '8', Amount: '$52.501' },
  ]);
  assert.equal(r.summary.failedAttempts, 1);
  assert.equal(r.summary.matchedSuccessfulCards, 0);
  assert.equal(r.summary.issues.non_final_or_reversed_payment, 2);
  assert.equal(r.summary.issues.payment_type_not_verified, 2);
  assert.equal(r.summary.issues.missing_payer_id, 1);
  assert.equal(r.summary.issues.unmapped_transaction_status, 1);
  assert.equal(r.summary.issues.invalid_transaction_money, 1);
});

test('holds every duplicate and does not join onto an ambiguous or absent invoice', () => {
  const r = go([{ ...pay, Id: 'a' }, { ...pay, Id: 'a' }, { ...pay, Id: 'b' },
    { ...pay, Id: 'c', 'Invoice Id': 'MISSING' }], [invoice, invoice]);
  assert.equal(r.summary.matchedSuccessfulCards, 0);
  assert.equal(r.summary.issues.duplicate_invoice, 2);
  assert.equal(r.summary.issues.duplicate_transaction, 2);
  assert.equal(r.summary.issues.invoice_not_in_export, 2);
});

test('rejects ambiguous required headers and malformed rows', () => {
  assert.throws(() => reconcile(ih + ',Invoice\n', th, { tenant: 'a' }), /one Invoice column/);
  assert.throws(() => reconcile(ih + '\nfive,cells\n', th, { tenant: 'a' }), /record 2/);
  assert.throws(() => reconcile(ih, th, {}), /Tenant scope/);
});

test('the command reports counts, exits on holds, and leaves input files unchanged', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opus-billing-fixture-'));
  try {
    const invoices = path.join(dir, 'invoices.csv');
    const transactions = path.join(dir, 'transactions.csv');
    const input = csv(th, [{ ...pay, Id: 'TX1' }, { ...pay, Id: 'TX2' }]);
    fs.writeFileSync(invoices, csv(ih, [invoice]));
    fs.writeFileSync(transactions, input);
    const run = () => spawnSync(process.execPath,
      [require.resolve('../opus-billing-dry-run.cjs'), invoices, transactions, 'school-fixture'],
      { encoding: 'utf8', env: {} });
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).matchedSuccessfulCards, 2);
    assert.doesNotMatch(result.stdout, /STUDENT|TX1|PAYER|private@example/);
    assert.equal(fs.readFileSync(transactions, 'utf8'), input);
    fs.writeFileSync(transactions, csv(thNoSurcharge, [{ ...pay, Id: 'TX1' }, { ...pay, Id: 'TX2' }]));
    const withoutSurcharge = run();
    assert.equal(withoutSurcharge.status, 0, withoutSurcharge.stderr);
    assert.equal(JSON.parse(withoutSurcharge.stdout).surcharge.column, 'missing');
    fs.writeFileSync(transactions, csv(th, [{ ...pay, Id: 'TX1', 'Payment Type': 'PPL' }]));
    const hold = run();
    assert.equal(hold.status, 2);
    assert.equal(JSON.parse(hold.stdout).issues.payment_type_not_verified, 1);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['invoices.csv', 'transactions.csv']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('retains the source identity for a blank invoice total without inventing zero', () => {
  const r = go([{ ...pay, Id: 'TX1' }], [{ ...invoice, 'Total Due': '' }]);
  assert.equal(r.invoices.length, 1);
  assert.equal(r.invoices[0].totalDueCents, null);
  assert.equal(r.invoices[0].remainingDueCents, 0);
  assert.equal(r.summary.closedUnknownTotals, 1);
  assert.equal(r.payments[0].disposition, 'matched_successful_card');
  assert.deepEqual(r.summary.issues, {});
  const zero = go([], [{ ...invoice, 'Total Due': '$0.00' }]);
  assert.equal(zero.invoices[0].totalDueCents, 0);
  assert.equal(zero.summary.closedUnknownTotals, 0);
  const open = go([], [{ ...invoice, Status: 'Open', 'Total Due': '' }]);
  assert.equal(open.invoices[0].remainingDueCents, null);
  assert.deepEqual(open.summary.issues, { missing_invoice_total: 1 });
});

const cash = { ...pay, Id: 'cash', 'Payment Type': 'Cash', 'Last 4': '', 'Date funded': '' };
test('Checks remain staff-recorded; missing invoices and negative Cash stay on hold', () => {
  const check = { ...cash, Id: 'check', 'Payment Type': 'Check' };
  const r = go([check, { ...check, Id: 'later', 'Invoice Id': '2027' }, { ...cash, Amount: '-$140.00' }]);
  assert.equal(r.summary.matchedRecordedChecks, 1);
  assert.equal(r.summary.matchedRecordedCash, 0);
  assert.equal(r.payments[0].paymentType, 'Check');
  assert.equal(r.payments[0].bankVerified, false);
  assert.equal(r.payments[0].evidence, 'staff_recorded');
  assert.equal(r.payments[2].amountCents, -14000);
  assert.ok(r.payments.slice(1).every(p => p.disposition === 'hold'));
  assert.deepEqual(r.summary.issues, { invoice_not_in_export: 1, negative_cash_requires_review: 1 });
  assert.equal(go([check, { ...cash, Amount: '$53.00' }]).summary.issues.payments_exceed_invoice_total, 1);
  assert.equal(go([{ ...check, Brand: 'Visa' }]).summary.matchedRecordedChecks, 0);
});

test('only verified full refunds link both entries; replacement payment counts once', () => {
  const original = { ...pay, Id: 'orig', Status: 'Refunded' };
  const reversal = { ...pay, Id: 'rev', Amount: '-$52.50' };
  const tx = [reversal, original, { ...pay, Id: 'replacement', Amount: '$105.00' }];
  const pending = go(tx);
  assert.equal(pending.summary.pendingRefundPairs, 1);
  assert.ok(pending.payments.slice(0, 2).every(p => p.disposition === 'hold' && !p.relatedSourceKey));
  const approval = { tenant: 'school-a', originalId: 'orig', reversalId: 'rev' };
  const run = (rows, verifiedRefunds = [approval]) => reconcile(csv(ih, [invoice]), csv(th, rows), { tenant: 'school-a', verifiedRefunds });
  const r = run(tx);
  assert.equal(r.summary.verifiedRefundPairs, 1);
  assert.equal(r.summary.matchedSuccessfulCards, 1);
  assert.deepEqual(r.summary.issues, {});
  assert.deepEqual(r.payments.map(p => p.disposition), ['refund_reversal', 'refunded_original', 'matched_successful_card']);
  assert.equal(r.payments[0].amountCents + r.payments[1].amountCents, 0);
  assert.deepEqual(r.payments[0].relatedSourceKey, r.payments[1].sourceKey);
  assert.deepEqual(r.payments[1].relatedSourceKey, r.payments[0].sourceKey);
  assert.throws(() => run(tx, [approval, approval]), /Invalid refund/);
  assert.throws(() => run(tx, [{ ...approval, tenant: 'other' }]), /Invalid refund/);
  assert.throws(() => run([...tx, { ...original, Id: 'duplicate' }]), /unique pair/);
  for (const change of [{ 'Last 4': '2222' }, { 'Payer ID': 'other' }, { Amount: '-$50.00' }, { 'Invoice Id': 'other' }]) {
    assert.throws(() => run([original, { ...reversal, ...change }]), /unique pair/);
  }
});

test('staff-recorded Cash retains its method and participates in mixed payment checks', () => {
  const r = go([cash, { ...pay, Id: 'card' }]);
  assert.equal(r.summary.matchedRecordedCash, 1);
  assert.equal(r.summary.matchedSuccessfulCards, 1);
  assert.deepEqual(r.summary.issues, {});
  assert.equal(r.payments[0].paymentType, 'Cash');
  assert.equal(r.payments[0].bankVerified, false);
  assert.equal(r.payments[0].evidence, 'staff_recorded');
  assert.equal(r.payments[0].fundedDate, '');
  assert.equal(go([cash, { ...pay, Id: 'card', Amount: '$52.51' }]).summary.issues.payments_exceed_invoice_total, 1);
});

test('method conflicts stay flagged and excluded from recorded payments', () => {
  const r = reconcile(csv(ih, [invoice]), csv(th, [cash, { ...cash, Id: 'other', Brand: 'Visa' }]),
    { tenant: 'school-a', disputedPaymentIds: new Set(['cash']) });
  assert.equal(r.summary.issues.payment_method_discrepancy, 2);
  assert.equal(r.summary.matchedRecordedCash, 0);
  assert.ok(r.payments.every(p => p.methodDisputed && p.disposition === 'hold' && p.paymentType === 'Cash'));
  for (const Status of ['Voided', 'Processing']) {
    assert.equal(go([cash], [{ ...invoice, Status }]).summary.issues.invoice_status_requires_review, 1);
  }
  for (const change of [{ Status: 'Failed' }, { 'Payer ID': '' }, { Amount: '-$1.00' }]) {
    assert.equal(go([{ ...cash, ...change }]).summary.matchedRecordedCash, 0);
  }
});

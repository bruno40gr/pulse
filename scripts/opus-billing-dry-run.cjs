/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS dry-run CLI. */
'use strict';

const fs = require('node:fs');
const Papa = require('papaparse');

const invoiceFields = ['Invoice', 'Identifier', 'Client Id 1', 'Client Id 2', 'Client Id 3',
  'Due Date', 'Closed Date', 'Total Due', 'Taxes Due', 'Discounts', 'Status'];
const paymentFields = ['Id', 'Invoice Id', 'Payer ID', 'Payment Type', 'Amount',
  'Date posted', 'Date funded', 'Status'];
const optionalPaymentFields = ['Surcharge', 'Brand', 'Last 4'];
const invoiceStates = new Set(['Open', 'Closed', 'Voided', 'Processing']);
const heldPaymentStates = new Set(['Processing', 'Refunded', 'Partially Refunded', 'Voided']);

function readCsv(raw, fields, source, optionalFields = []) {
  const parsed = Papa.parse(raw, { delimiter: ',', header: false, skipEmptyLines: 'greedy' });
  const [header, ...rows] = parsed.data;
  if (parsed.errors.length || !header?.length) throw new Error(source + ': invalid CSV.');
  const keys = new Map();
  for (const field of fields) {
    const matches = header.flatMap((name, i) => name === field ? [i] : []);
    if (matches.length !== 1) throw new Error(source + ': expected one ' + field + ' column.');
    keys.set(field, matches[0]);
  }
  const presentOptional = new Set();
  for (const field of optionalFields) {
    const matches = header.flatMap((name, i) => name === field ? [i] : []);
    if (matches.length > 1) throw new Error(source + ': expected at most one ' + field + ' column.');
    if (matches.length === 1) {
      keys.set(field, matches[0]);
      presentOptional.add(field);
    }
  }
  const repeatedUnmappedHeader = header.length !== new Set(header).size;
  return { repeatedUnmappedHeader, optionalFields: presentOptional, rows: rows.map((cells, i) => {
    if (cells.length !== header.length) throw new Error(source + ': wrong column count in record ' + (i + 2) + '.');
    const values = Object.fromEntries(fields.map(field => [field, cells[keys.get(field)]]));
    for (const field of presentOptional) values[field] = cells[keys.get(field)];
    return [i + 2, values];
  }) };
}

function cents(value, optional = false) {
  if (value === '' && optional) return null;
  const match = /^(-?)(?:\$)?(\d+|\d{1,3}(?:,\d{3})+)\.(\d{2})$/.exec(value);
  if (!match) throw new Error('Invalid money');
  const magnitude = BigInt(match[2].replaceAll(',', '')) * 100n + BigInt(match[3]);
  if (magnitude > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Amount out of range');
  return Number(magnitude) * (match[1] ? -1 : 1);
}

function frequency(rows, field) {
  const counts = new Map();
  for (const [, row] of rows) counts.set(row[field], (counts.get(row[field]) ?? 0) + 1);
  return counts;
}

// A unique candidate is review evidence only. The source has no parent transaction ID.
function reviewRefunds(groups, scope, note) {
  const approvals = new Map();
  const used = new Set();
  for (const { tenant, originalId, reversalId } of scope.verifiedRefunds ?? []) {
    if (tenant !== scope.tenant || !originalId || !reversalId || originalId === reversalId
      || used.has(originalId) || used.has(reversalId)) throw new Error('Invalid refund approval.');
    used.add(originalId);
    used.add(reversalId);
    approvals.set(originalId, reversalId);
  }
  let verifiedRefundPairs = 0;
  let pendingRefundPairs = 0;
  for (const group of groups.values()) {
    const original = group.find(x => x.payment.amountCents > 0);
    const reversal = group.find(x => x.payment.amountCents < 0);
    if (group.length !== 2 || !original || !reversal || original.card !== reversal.card) {
      for (const entry of group) note('transactions', entry.record, 'unresolved_refund_entry');
      continue;
    }
    const a = original.payment;
    const b = reversal.payment;
    if (approvals.get(a.sourceKey[2]) !== b.sourceKey[2]) {
      pendingRefundPairs++;
      note('transactions', original.record, 'refund_pair_requires_verification');
      note('transactions', reversal.record, 'refund_pair_requires_verification');
      continue;
    }
    approvals.delete(a.sourceKey[2]);
    verifiedRefundPairs++;
    a.disposition = 'refunded_original';
    b.disposition = 'refund_reversal';
    a.relatedSourceKey = b.sourceKey;
    b.relatedSourceKey = a.sourceKey;
  }
  if (approvals.size) throw new Error('Refund approval does not match a unique pair in this report.');
  return { verifiedRefundPairs, pendingRefundPairs };
}

function reconcile(invoiceCsv, transactionCsv, scope) {
  if (typeof scope?.tenant !== 'string' || !scope.tenant.trim()) throw new Error('Tenant scope is required.');
  const invoices = readCsv(invoiceCsv, invoiceFields, 'Invoices');
  const transactions = readCsv(transactionCsv, paymentFields, 'Transactions', optionalPaymentFields);
  const surchargeColumn = transactions.optionalFields.has('Surcharge');
  const invoiceCount = frequency(invoices.rows, 'Invoice');
  const txCount = frequency(transactions.rows, 'Id');
  const invoiceById = new Map();
  const payments = [];
  const refundGroups = new Map();
  const issues = [];
  let surchargeReportedRows = 0;
  let surchargeUnknownRows = 0;
  let surchargeTotalCents = 0;
  const note = (source, record, code) => issues.push({ source, record, code });
  const sourceKey = id => [scope.tenant, 'opus1', id];

  for (const [record, row] of invoices.rows) {
    const id = row.Invoice;
    if (!id.trim() || invoiceCount.get(id) !== 1) {
      note('invoices', record, id.trim() ? 'duplicate_invoice' : 'missing_invoice_id');
      continue;
    }
    if (!invoiceStates.has(row.Status)) {
      note('invoices', record, 'unmapped_invoice_status');
      continue;
    }
    try {
      const totalDueCents = cents(row['Total Due'], true);
      if (totalDueCents === null && row.Status !== 'Closed') note('invoices', record, 'missing_invoice_total');
      invoiceById.set(id, {
        record, sourceKey: sourceKey(id), identifier: row.Identifier,
        studentIds: [row['Client Id 1'], row['Client Id 2'], row['Client Id 3']].filter(Boolean),
        sourceStatus: row.Status, dueDate: row['Due Date'], closedDate: row['Closed Date'],
        totalDueCents, remainingDueCents: row.Status === 'Closed' ? 0 : null,
        taxesDueCents: cents(row['Taxes Due'], true),
        discountsCents: cents(row.Discounts, true),
      });
    } catch {
      note('invoices', record, 'invalid_invoice_money');
    }
  }

  for (const [record, row] of transactions.rows) {
    const id = row.Id;
    const invoiceId = row['Invoice Id'];
    const cash = row['Payment Type'] === 'Cash';
    const manual = cash || row['Payment Type'] === 'Check';
    const disputed = scope.disputedPaymentIds?.has(id) || Boolean(manual && (row.Brand?.trim() || row['Last 4']?.trim()));
    if (disputed) note('transactions', record, 'payment_method_discrepancy');
    if (!id.trim() || txCount.get(id) !== 1) {
      note('transactions', record, id.trim() ? 'duplicate_transaction' : 'missing_transaction_id');
      continue;
    }
    const invoice = invoiceById.get(invoiceId);
    const matched = invoice !== undefined;
    const payerId = row['Payer ID'];
    if (!matched) note('transactions', record, 'invoice_not_in_export');
    if (!payerId.trim()) note('transactions', record, 'missing_payer_id');
    let disposition = 'hold';
    try {
      const amountCents = cents(row.Amount);
      const hasSurcharge = Object.hasOwn(row, 'Surcharge');
      const surchargeCents = hasSurcharge && row.Surcharge !== ''
        ? cents(row.Surcharge, true)
        : null;
      if (surchargeCents === null) {
        if (hasSurcharge) surchargeUnknownRows++;
      } else {
        surchargeReportedRows++;
        surchargeTotalCents += surchargeCents;
      }
      let refundGroup;
      const refundEntry = row['Payment Type'] === 'Credit Card' && (
        (row.Status === 'Refunded' && amountCents > 0) || (row.Status === 'Successful' && amountCents < 0));
      if (row.Status === 'Failed') disposition = 'failed_attempt';
      else if (refundEntry) {
        if (!invoice || !payerId.trim() || disputed || ['Voided', 'Processing'].includes(invoice.sourceStatus)
          || (surchargeCents !== null && (surchargeCents < 0 || surchargeCents > Math.abs(amountCents)))) {
          note('transactions', record, 'unresolved_refund_entry');
        } else {
          const key = JSON.stringify([invoiceId, payerId, Math.abs(amountCents)]);
          if (!refundGroups.has(key)) refundGroups.set(key, []);
          refundGroup = refundGroups.get(key);
        }
      } else if (heldPaymentStates.has(row.Status)) note('transactions', record, 'non_final_or_reversed_payment');
      else if (row.Status !== 'Successful') note('transactions', record, 'unmapped_transaction_status');
      else if (!manual && row['Payment Type'] !== 'Credit Card') note('transactions', record, 'payment_type_not_verified');
      else if (cash && amountCents < 0) note('transactions', record, 'negative_cash_requires_review');
      else if (amountCents <= 0 || (surchargeCents !== null && surchargeCents < 0)) {
        note('transactions', record, 'unexpected_payment_amount');
      } else if (surchargeCents !== null && surchargeCents > amountCents) {
        note('transactions', record, 'surcharge_exceeds_payment');
      } else if (invoice && payerId.trim() && !disputed) {
        if (invoice.sourceStatus === 'Voided' || invoice.sourceStatus === 'Processing') {
          note('transactions', record, 'invoice_status_requires_review');
        } else if (invoice.totalDueCents !== null || invoice.sourceStatus === 'Closed') {
          disposition = manual ? (cash ? 'matched_recorded_cash' : 'matched_recorded_check') : 'matched_successful_card';
        }
      }

      const payment = {
        sourceKey: sourceKey(id), invoiceSourceKey: sourceKey(invoiceId), payerId,
        paymentType: row['Payment Type'], sourceStatus: row.Status,
        methodDisputed: disputed,
        ...(manual ? { evidence: 'staff_recorded', bankVerified: false } : {}),
        postedDate: row['Date posted'], fundedDate: row['Date funded'],
        amountCents, surchargeCents, disposition,
      };
      payments.push(payment);
      refundGroup?.push({ record, payment, card: JSON.stringify([row.Brand, row['Last 4']]) });
    } catch {
      note('transactions', record, 'invalid_transaction_money');
    }
  }

  const refundSummary = reviewRefunds(refundGroups, scope, note);
  const receivedByInvoice = new Map();
  for (const payment of payments) {
    if (!['matched_successful_card', 'matched_recorded_cash', 'matched_recorded_check'].includes(payment.disposition)) continue;
    const invoiceId = payment.invoiceSourceKey[2];
    receivedByInvoice.set(invoiceId, (receivedByInvoice.get(invoiceId) ?? 0) + payment.amountCents);
  }
  for (const invoice of invoiceById.values()) {
    if (invoice.totalDueCents !== null && (receivedByInvoice.get(invoice.sourceKey[2]) ?? 0) > invoice.totalDueCents) {
      note('invoices', invoice.record, 'payments_exceed_invoice_total');
    }
  }

  const issueCounts = {};
  for (const { code } of issues) issueCounts[code] = (issueCounts[code] ?? 0) + 1;
  return {
    invoices: [...invoiceById.values()], payments, issues,
    summary: {
      mode: 'dry_run', writes: 0, openingBalances: 'blocked',
      invoiceRows: invoices.rows.length, transactionRows: transactions.rows.length,
      closedUnknownTotals: [...invoiceById.values()].filter(x => x.sourceStatus === 'Closed' && x.totalDueCents === null).length,
      matchedRecordedCash: payments.filter(x => x.disposition === 'matched_recorded_cash').length,
      matchedRecordedChecks: payments.filter(x => x.disposition === 'matched_recorded_check').length,
      ...refundSummary,
      matchedSuccessfulCards: payments.filter(x => x.disposition === 'matched_successful_card').length,
      failedAttempts: payments.filter(x => x.disposition === 'failed_attempt').length,
      surcharge: {
        column: surchargeColumn ? 'reported' : 'missing',
        reportedRows: surchargeReportedRows,
        unknownRows: surchargeUnknownRows,
        totalCents: surchargeTotalCents,
      },
      issues: issueCounts,
      repeatedUnmappedHeaders: invoices.repeatedUnmappedHeader || transactions.repeatedUnmappedHeader,
    },
  };
}

module.exports = { reconcile };

if (require.main === module) {
  const [, , invoicePath, transactionPath, tenant, ...extra] = process.argv;
  if (!invoicePath || !transactionPath || !tenant || extra.length) {
    console.error('Usage: node scripts/opus-billing-dry-run.cjs INVOICES.csv TRANSACTIONS.csv TENANT');
    process.exitCode = 2;
  } else {
    try {
      let input;
      try {
        input = [fs.readFileSync(invoicePath, 'utf8'), fs.readFileSync(transactionPath, 'utf8')];
      } catch { throw new Error('Could not read both source CSV files.'); }
      const { summary } = reconcile(...input, { tenant });
      console.log(JSON.stringify(summary, null, 2));
      if (Object.keys(summary.issues).length) process.exitCode = 2;
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'Dry run failed.');
      process.exitCode = 2;
    }
  }
}

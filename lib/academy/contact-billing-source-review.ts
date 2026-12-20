import { readOnlySourceBilling, type BillingSourceSnapshot } from '../contact-billing-source'

/** Fictional view fixtures; no CSV parsing, imports, customer details or network. */
export function createSourceBillingReview() {
  const transaction = (id: string, charge: string, cents: number, status = 'Successful', surchargeCents?: number) => ({
    id, charge, cents, ...(surchargeCents === undefined ? {} : { surchargeCents }),
    source: 'opus1' as const, payerId: 'review:payer', method: 'Credit Card',
    sourceStatus: status, date: '2026-12-10', postedDate: '2026-12-10', fundedDate: '2026-12-12',
    receiptEligible: status === 'Successful',
  })
  const snapshot: BillingSourceSnapshot = {
    tenant: 'review:tenant', account: 'review:account', name: 'Review account',
    students: [{ id: 'review:student', name: 'Review student' }],
    invoices: [
      { id: 'review:split', reference: 'INV-SPLIT-105', student: 'review:student', status: 'Closed', due: '2026-12-01', totalCents: 10500, recordedPaidCents: 10500 },
      { id: 'review:partial', reference: 'INV-PARTIAL-105', student: 'review:student', status: 'Open', due: '2026-12-01', totalCents: 10500, recordedPaidCents: 5250 },
      { id: 'review:unknown', reference: 'INV-UNKNOWN', student: 'review:student', status: 'Open', due: '2026-12-01', totalCents: null, recordedPaidCents: 0 },
    ],
    transactions: [transaction('review:split:1', 'review:split', 5250, 'Successful', 300), transaction('review:split:2', 'review:split', 5250),
      transaction('review:partial:1', 'review:partial', 5250), transaction('review:failed', 'review:partial', 5250, 'Failed')],
  }
  return readOnlySourceBilling(snapshot, { tenant: snapshot.tenant, account: snapshot.account })
}
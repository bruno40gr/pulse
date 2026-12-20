import type { BillingAccount, BillingTransaction, Charge } from './contact-billing'

/** Display boundary only: accepts normalized records, never CSVs or importer output. */
export type BillingSourceSnapshot = {
  tenant: string
  account: string
  name: string
  students: BillingAccount['students']
  invoices: {
    id: string; reference: string; student: string | null; payerId?: string
    status: string; due: string; totalCents: number | null; recordedPaidCents: number
  }[]
  transactions: BillingTransaction[]
}

/** Opus1 stays authoritative. This boundary cannot establish opening balances. */
export function readOnlySourceBilling(snapshot: BillingSourceSnapshot, scope: { tenant: string; account: string }): BillingAccount {
  if (snapshot.tenant !== scope.tenant || snapshot.account !== scope.account) throw Error('Billing scope does not match.')
  const ids = new Set<string>()
  const charges: Charge[] = snapshot.invoices.map(invoice => {
    if (!invoice.id || ids.has(invoice.id)
      || invoice.totalCents !== null && (!Number.isSafeInteger(invoice.totalCents) || invoice.totalCents < 0)
      || !Number.isSafeInteger(invoice.recordedPaidCents) || invoice.recordedPaidCents < 0) throw Error('Invalid billing snapshot.')
    ids.add(invoice.id)
    return { id: invoice.id, reference: invoice.reference, description: invoice.reference,
      student: invoice.student, payerId: invoice.payerId, due: invoice.due, source: 'opus1',
      sourceStatus: invoice.status, cents: invoice.totalCents ?? 0, totalUnavailable: invoice.totalCents === null,
      credit: 0, paid: invoice.recordedPaidCents, draft: false, balance: { verified: false, cents: null } }
  })
  const transactionIds = new Set<string>()
  for (const transaction of snapshot.transactions) {
    if (!transaction.id || transactionIds.has(transaction.id) || !ids.has(transaction.charge)
      || transaction.source !== 'opus1' || !Number.isSafeInteger(transaction.cents)
      || transaction.surchargeCents !== undefined && transaction.surchargeCents !== null
        && (!Number.isSafeInteger(transaction.surchargeCents) || transaction.surchargeCents < 0
          || transaction.surchargeCents > transaction.cents)
      || transaction.receiptEligible && (transaction.sourceStatus !== 'Successful'
        || transaction.method !== 'Credit Card' || transaction.cents <= 0 || !transaction.payerId)) {
      throw Error('Invalid billing transaction.')
    }
    transactionIds.add(transaction.id)
  }
  for (const charge of charges) {
    const received = snapshot.transactions.filter(transaction => transaction.charge === charge.id && transaction.receiptEligible === true)
      .reduce((sum, transaction) => sum + transaction.cents, 0)
    if (received !== charge.paid) throw Error('Recorded payments do not match receipts.')
  }
  return { name: snapshot.name, students: snapshot.students.map(student => ({ ...student })), charges,
    transactions: snapshot.transactions.map(transaction => ({ ...transaction })),
    balancesVerified: false, detailed: true, canWrite: false, canSelectPayer: false, canEditArrangements: false }
}
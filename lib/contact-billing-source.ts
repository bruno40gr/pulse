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
  return projectSource(snapshot, scope, new Set())
}

function projectSource(snapshot: BillingSourceSnapshot, scope: { tenant: string; account: string }, recorded: Set<string>): BillingAccount {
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
  const entries = new Map(snapshot.transactions.map(t => [t.id, t]))
  const transactionIds = new Set<string>()
  for (const transaction of snapshot.transactions) {
    if (transaction.recordedPayment !== undefined || !transaction.id || transactionIds.has(transaction.id) || !ids.has(transaction.charge)
      || transaction.source !== 'opus1' || !Number.isSafeInteger(transaction.cents)
      || transaction.surchargeCents !== undefined && transaction.surchargeCents !== null
        && (!Number.isSafeInteger(transaction.surchargeCents) || transaction.surchargeCents < 0
          || transaction.surchargeCents > transaction.cents)
      || transaction.receiptEligible && (transaction.sourceStatus !== 'Successful'
        || transaction.method !== 'Credit Card' || transaction.cents <= 0 || (!transaction.payerId && !transaction.differentActor))) {
      throw Error('Invalid billing transaction.')
    }
    const history = transaction.cashHistory
    if (history) {
      const original = history.kind === 'original'
      const linkedId = original ? history.reversalId : history.originalId
      const linked = linkedId && entries.get(linkedId)
      const opposite = linked ? linked.cashHistory : undefined
      const invoice = charges.find(c => c.id === transaction.charge)
      if (invoice?.sourceStatus !== 'Voided' || transaction.method !== 'Cash' || (!transaction.payerId?.trim() && !transaction.differentActor)
        || transaction.receiptEligible !== false || transaction.surchargeCents || invoice.totalUnavailable
        || !transaction.cents || Math.abs(transaction.cents) !== invoice.cents
        || (original ? transaction.cents < 0 || !['Successful', 'Refunded'].includes(transaction.sourceStatus ?? '')
          : history.kind !== 'reversal' || transaction.cents > 0 || transaction.sourceStatus !== 'Successful' || history.cashReturnVerified !== false)
        || (original || linkedId !== undefined) && (!linked || linked.charge !== transaction.charge
          || linked.differentActor !== transaction.differentActor || linked.payerId !== transaction.payerId || linked.cents !== -transaction.cents
          || (original ? opposite?.kind !== 'reversal' || opposite.originalId !== transaction.id
            : opposite?.kind !== 'original' || opposite.reversalId !== transaction.id))) {
        throw Error('Invalid historical cash link.')
      }
    }
    transactionIds.add(transaction.id)
  }
  for (const charge of charges) {
    const received = snapshot.transactions.filter(transaction => transaction.charge === charge.id
      && (transaction.receiptEligible === true || recorded.has(transaction.id)))
      .reduce((sum, transaction) => sum + transaction.cents, 0)
    if (received !== charge.paid) throw Error('Recorded payments do not match receipts.')
  }
  return { name: snapshot.name, students: snapshot.students.map(student => ({ ...student })), charges,
    transactions: snapshot.transactions.map(transaction => ({ ...transaction })),
    balancesVerified: false, detailed: true, canWrite: false, canSelectPayer: false, canEditArrangements: false }
}

function checkedText(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 256 || /[\r\n\t]/.test(value)) {
    throw Error('Invalid invoice text.')
  }
  return value.trim()
}

type ReviewedSnapshot = Omit<BillingSourceSnapshot, 'invoices' | 'transactions'> & {
  reviewedPlans?: BillingAccount['reviewedPlans']
  asOf: string; expectedBalance: number; invoiceCount: number; transactionCount: number
  invoices: (BillingSourceSnapshot['invoices'][number] & { remainingCents: number
    recipient?: string | null; studentNames?: string[] | null; description?: string | null })[]
  transactions: (BillingTransaction & { evidence: string })[]
}

function validSourceDate(value: unknown) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000-') &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

/** Only for the server's scoped, reviewed snapshot query. Never infer an amount due. */
export function reviewedSourceBilling(snapshot: ReviewedSnapshot, scope: { tenant: string; account: string; asOf: string }): BillingAccount {
  if (!validSourceDate(snapshot.asOf) || snapshot.asOf !== scope.asOf || !snapshot.invoices.length || snapshot.invoiceCount !== snapshot.invoices.length
    || snapshot.transactionCount !== snapshot.transactions.length || !Number.isSafeInteger(snapshot.expectedBalance)) {
    throw Error('Incomplete billing snapshot.')
  }
  const students = new Set(snapshot.students.map(s => s.id))
  let total = 0
  for (const invoice of snapshot.invoices) {
    const { status, totalCents, recordedPaidCents, remainingCents } = invoice
    if (!validSourceDate(invoice.due) || !invoice.payerId?.trim() || (invoice.student !== null && !students.has(invoice.student))
      || !Number.isSafeInteger(remainingCents) || remainingCents < 0
      || !['Open', 'Closed', 'Voided'].includes(status) || (status === 'Voided' && recordedPaidCents !== 0)
      || (status === 'Closed' && recordedPaidCents !== (totalCents ?? 0))
      || (totalCents !== null && recordedPaidCents > totalCents)
      || (status === 'Open' ? totalCents === null || remainingCents === 0 || totalCents - recordedPaidCents !== remainingCents : remainingCents !== 0)) {
      throw Error('Invalid verified invoice.')
    }
    total += remainingCents
  }
  if (total !== snapshot.expectedBalance) throw Error('Balance mismatch.')
  const recorded = new Set<string>()
  const payments = new Map(snapshot.transactions.map(t => [t.id, t]))
  const reversed = new Set<string>()
  for (const payment of snapshot.transactions) {
    const invoice = snapshot.invoices.find(i => i.id === payment.charge)
    if (!invoice || payment.recordedReturn !== undefined || (payment.differentActor === true ? payment.payerId != null : payment.payerId !== invoice.payerId)
      || (payment.settlementVerified !== undefined && payment.settlementVerified !== false)) throw Error('Invalid transaction identity.')
    if (payment.evidence === 'card_original' || payment.evidence === 'card_reversal') {
      if (payment.cashHistory || payment.method !== 'Credit Card' || payment.receiptEligible !== false
        || payment.settlementVerified !== false || invoice.totalCents === null || invoice.status === 'Open'
        || !Number.isFinite(Date.parse(payment.date))) throw Error('Invalid card history.')
      if (payment.evidence === 'card_original') {
        if (payment.originalId != null || payment.cents <= 0 || !['Refunded', 'Partially Refunded'].includes(payment.sourceStatus ?? '')) {
          throw Error('Invalid original charge.')
        }
      } else {
        const original = payments.get(payment.originalId ?? '')
        if (!original || original.evidence !== 'card_original' || original.charge !== payment.charge
          || original.payerId !== payment.payerId || original.differentActor !== payment.differentActor
          || reversed.has(original.id) || payment.cents >= 0 || payment.sourceStatus !== 'Successful'
          || Date.parse(original.date) > Date.parse(payment.date)
          || (original.sourceStatus === 'Refunded' ? original.cents !== -payment.cents : original.cents <= -payment.cents)) {
          throw Error('Invalid signed reversal.')
        }
        reversed.add(original.id)
      }
      recorded.add(payment.id)
      continue
    }
    if (!payment.cashHistory && payment.originalId != null) throw Error('Unexpected reversal link.')
    if (payment.cashHistory) {
      const expected = payment.cashHistory.kind === 'original' ? 'cash_original' : 'cash_reversal'
      if (payment.evidence !== expected) throw Error('Invalid reversal evidence.')
      continue // projectSource checks both directions, signed amounts and void status.
    }
    const successful = payment.sourceStatus === 'Successful'
    const evidence = payment.method === 'Credit Card' ? 'matched_successful_card'
      : payment.method === 'Check' ? 'matched_recorded_check' : payment.method === 'Cash' ? 'matched_recorded_cash' : null
    if (!evidence || (!payment.payerId?.trim() && !payment.differentActor) || payment.cents <= 0 || payment.cashHistory
      || (!successful && payment.sourceStatus !== 'Failed') || payment.receiptEligible !== (successful && payment.method === 'Credit Card')
      || payment.evidence !== (successful ? evidence : 'failed_attempt')) throw Error('Invalid payment evidence.')
    if (successful && !payment.receiptEligible) recorded.add(payment.id)
  }
  if (snapshot.transactions.some(t => t.evidence === 'card_original' && !reversed.has(t.id))) throw Error('Missing reversal.')
  const data = projectSource(snapshot, scope, recorded)
  for (const entry of data.transactions ?? []) {
    if (recorded.has(entry.id) && (entry.method === 'Cash' || entry.method === 'Check')) entry.recordedPayment = true
    if (entry.method === 'Credit Card' && entry.originalId) {
      entry.recordedReturn = payments.get(entry.originalId)?.sourceStatus === 'Refunded' ? 'full' : 'partial'
    }
  }
  data.charges.forEach((charge, i) => {
    const { remainingCents, recipient, studentNames, description } = snapshot.invoices[i]
    charge.balance = { verified: true, cents: remainingCents }
    if (recipient != null) charge.recipient = checkedText(recipient)
    if (studentNames != null) {
      if (charge.student || !Array.isArray(studentNames) || !studentNames.length || studentNames.length > 3) {
        throw Error('Invalid invoice students.')
      }
      charge.studentNames = studentNames.map(checkedText)
      if (description != null) charge.description = checkedText(description)
    } else if (description != null) throw Error('Missing invoice students.')
  })
  if (Array.isArray(snapshot.reviewedPlans)) {
    const ids = new Set<string>()
    data.reviewedPlans = snapshot.reviewedPlans.map(plan => {
      const enrollment = checkedText(plan.enrollment)
      const { priceCents, frequency } = plan
      if (ids.has(enrollment) || (priceCents != null && (!Number.isSafeInteger(priceCents) || priceCents < 0))
        || (frequency != null && frequency !== 'Monthly plan')) throw Error('Invalid reviewed plan.')
      ids.add(enrollment)
      return { enrollment, student: checkedText(plan.student), payerName: checkedText(plan.payerName),
        priceCents: priceCents ?? undefined, frequency: frequency ?? undefined }
    })
  }
  return { ...data, balancesVerified: true, partialAsOf: snapshot.asOf }
}
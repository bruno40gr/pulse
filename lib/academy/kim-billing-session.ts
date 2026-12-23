import { billingPayers, isReceipt, remaining, type BillingAccount, type BillingTransaction } from '../contact-billing'
import { applyContactBillingReview, createContactBillingReview } from './contact-billing-review'

export type KimEvent = { id: string; invoice: string; date: string; cents: number } & (
  | { kind: 'payment' | 'decline'; payerId?: string; methodId: string; discount?: number; expected?: number }
  | { kind: 'refund'; originalId: string }
)

/** One local walkthrough per mount. No supplied account, persistence or payment provider. */
export function createKimBillingSession(schoolLogo?: string) {
  const initial = createContactBillingReview()
  let data: BillingAccount = { ...initial, ...(schoolLogo ? { schoolLogo } : {}), payerContacts: initial.payerContacts?.filter(p =>
    initial.holders?.some(holder => holder.id === p.id)) }
  const processed = new Map<string, string>()
  // Removing a saved card must not revoke a refund against its original receipt.
  const cardReceipts = new Set((initial.transactions ?? []).filter(t => isReceipt(t) &&
    initial.paymentMethods?.some(m => m.payerId === t.payerId && m.label === t.method)).map(t => t.id))
  const read = () => JSON.parse(JSON.stringify(data)) as BillingAccount

  function discounted(invoice: unknown, discount: unknown, expected: unknown) {
    const charge = data.charges.find(c => c.id === invoice)
    if (!charge || charge.source || charge.balance || charge.draft || typeof discount !== 'number'
      || !Number.isSafeInteger(discount) || discount < 0 || remaining(charge) !== expected
      || discount >= (remaining(charge) ?? 0)) throw Error('Check the discount and balance.')
    return { ...charge, discount: (charge.discount ?? 0) + discount }
  }

  function save(action: Record<string, unknown>) {
    if (!['record', 'cash', 'arrangement', 'issue', 'create', 'append-field', 'payer', 'method', 'remove-method'].includes(String(action.kind))) {
      throw Error('Unsupported local action.')
    }
    if (action.kind === 'remove-method' && !data.paymentMethods?.some(m => m.id === action.id)) throw Error('Card unavailable.')
    if (action.kind === 'payer' && data.students.some(s => s.id === action.id)) throw Error('Check contact details.')
    if (action.kind === 'record' && action.discount !== undefined) {
      const { id, invoice, discount, expected } = action
      if (typeof id !== 'string' || typeof expected !== 'number' || typeof discount !== 'number') throw Error('Invalid payment.')
      const signature = JSON.stringify(action)
      if (processed.get(id) === signature) return read()
      if (processed.has(id) || data.transactions?.some(t => t.id === id)) throw Error('Duplicate transaction.')
      const updated = discounted(invoice, discount, expected + discount)
      const next = { ...data, charges: data.charges.map(c => c.id === invoice ? updated : c) }
      data = applyContactBillingReview(next, JSON.parse(signature))
      processed.set(id, signature)
      return read()
    }
    if (typeof action.id === 'string' && processed.has(action.id)) throw Error('Duplicate transaction.')
    data = applyContactBillingReview(data, JSON.parse(JSON.stringify(action)))
    return read()
  }

  function refundable(invoice: string, originalId: string) {
    const history = data.transactions ?? []
    const charge = data.charges.find(c => c.id === invoice)
    const original = history.find(t => t.id === originalId && t.charge === invoice)
    if (!charge || charge.source || charge.draft || charge.balance || !original || original.source || !isReceipt(original)
      || !cardReceipts.has(original.id)) return 0
    const left = history.filter(t => t.originalId === originalId && t.charge === invoice)
      .reduce((sum, t) => sum + t.cents, original.cents)
    return Math.max(0, Math.min(left, charge.paid))
  }

  function post(event: KimEvent) {
    const { id, invoice, cents, date, kind } = event
    if (!id.trim() || !Number.isSafeInteger(cents) || cents <= 0 || !/^20\d\d-\d\d-\d\d$/.test(date)
      || !Number.isFinite(Date.parse(date)) || !new Date(date).toISOString().startsWith(date)) throw Error('Invalid payment.')
    const signature = JSON.stringify(event)
    if (processed.get(id) === signature) return read()
    const history = data.transactions ?? []
    if (history.some(t => t.id === id)) throw Error('Duplicate transaction.')
    const charge = data.charges.find(c => c.id === invoice)
    if (!charge || charge.draft || charge.source || charge.balance || (charge.issuedOn && date < charge.issuedOn)) {
      throw Error('Invalid invoice.')
    }
    const adjusted = kind === 'payment' && (event.discount !== undefined || event.expected !== undefined)
      ? discounted(invoice, event.discount ?? 0, event.expected) : charge
    let entry: BillingTransaction
    let delta = 0
    if (kind === 'refund') {
      const original = history.find(t => t.id === event.originalId && t.charge === invoice)
      if (!original || original.date.slice(0, 10) > date) {
        throw Error('Choose an original card payment.')
      }
      const available = refundable(invoice, original.id)
      if (cents > available) throw Error('Refund exceeds payment.')
      delta = -cents
      entry = { id, charge: invoice, date, cents: delta, payerId: original.payerId, method: original.method,
        originalId: original.id, receiptEligible: false, recordedReturn: cents === available ? 'full' : 'partial' }
    } else {
      const payerId = event.payerId === undefined ? charge.payerId : event.payerId
      if (!payerId || !billingPayers(data).some(p => p.id === payerId)) throw Error('Choose an account payer.')
      const method = data.paymentMethods?.find(m => m.id === event.methodId && m.payerId === payerId)
      if (!method || method.status || cents > (remaining(adjusted) ?? 0)
        || (kind !== 'payment' && kind !== 'decline')) throw Error('Check payment details.')
      if (kind === 'payment') delta = cents
      entry = { id, charge: invoice, date, cents, payerId: method.payerId, method: method.label,
        ...(kind === 'decline' ? { sourceStatus: 'Failed', failureReason: 'Card declined', receiptEligible: false } : {}) }
    }
    data = { ...data, transactions: [entry, ...history], charges: data.charges.map(c =>
      c.id === invoice ? { ...adjusted, paid: c.paid + delta } : c) }
    if (kind === 'payment') cardReceipts.add(id)
    processed.set(id, signature)
    return read()
  }
  return { read, save, post, refundable }
}
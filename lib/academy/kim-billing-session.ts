import { isReceipt, remaining, type BillingAccount, type BillingTransaction } from '../contact-billing'
import { applyContactBillingReview, createContactBillingReview } from './contact-billing-review'

export type KimEvent = { id: string; invoice: string; date: string; cents: number } & (
  | { kind: 'payment' | 'decline'; methodId: string }
  | { kind: 'refund'; originalId: string }
)

/** One local walkthrough per mount. No supplied account, persistence or payment provider. */
export function createKimBillingSession() {
  const initial = createContactBillingReview()
  let data: BillingAccount = { ...initial, payerContacts: initial.payerContacts?.filter(p =>
    initial.holders?.some(holder => holder.id === p.id)) }
  const processed = new Map<string, string>()
  const read = () => JSON.parse(JSON.stringify(data)) as BillingAccount

  function save(action: Record<string, unknown>) {
    if (!['record', 'cash', 'arrangement', 'issue', 'create', 'append-field'].includes(String(action.kind))) {
      throw Error('Unsupported local action.')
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
      || !data.paymentMethods?.some(m => m.payerId === original.payerId && m.label === original.method)) return 0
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
      const method = data.paymentMethods?.find(m => m.id === event.methodId && m.payerId === charge.payerId)
      if (!method || method.status || cents > (remaining(charge) ?? 0)
        || (kind !== 'payment' && kind !== 'decline')) throw Error('Check payment details.')
      if (kind === 'payment') delta = cents
      entry = { id, charge: invoice, date, cents, payerId: method.payerId, method: method.label,
        ...(kind === 'decline' ? { sourceStatus: 'Failed', failureReason: 'Card declined', receiptEligible: false } : {}) }
    }
    data = { ...data, transactions: [entry, ...history], charges: data.charges.map(c =>
      c.id === invoice ? { ...c, paid: c.paid + delta } : c) }
    processed.set(id, signature)
    return read()
  }
  return { read, save, post, refundable }
}
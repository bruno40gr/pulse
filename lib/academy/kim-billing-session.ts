import { billingPayers, isReceipt, remaining, type BillingAccount, type BillingTransaction } from '../contact-billing'
import { applyContactBillingReview, createContactBillingReview } from './contact-billing-review'
import { availableScheduleTeachers, shiftDate } from './academy-enrollment-schedule'
import { lessonPrice, newLesson } from './academy-staff-enrollment'
import type { BillingArrangement, SubscriptionChange } from '../contact-billing'

function validDay(value: string) {
  return /^20\d\d-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
}

// Kim has one full payment per calendar month. Never reprice a different cycle or a partial amount.
function replacementDate(plan: BillingArrangement) {
  const { nextInvoice, nextPayment, priceCents } = plan
  if (plan.frequency !== 'Monthly' || !nextInvoice || !nextPayment || !Number.isSafeInteger(priceCents) ||
    nextInvoice.cents !== priceCents || nextPayment.cents !== priceCents || !validDay(nextInvoice.date) ||
    !validDay(nextPayment.date) || nextPayment.date < nextInvoice.date ||
    nextPayment.date.slice(0, 7) !== nextInvoice.date.slice(0, 7)) return null
  return nextInvoice.date
}

// The walkthrough has four lessons per invoice. Keep its sample rates and
// first-cycle availability out of operational subscription decisions.
function choices(plan: BillingArrangement, plans: BillingArrangement[]): SubscriptionChange[] {
  const lesson = plan.lesson
  const start = replacementDate(plan)
  if (!start || !lesson || lesson.status !== 'active' || plan.scheduledChange) return []
  const [weekday, time] = lesson.regularTime.split(' at ')
  const first = Array.from({ length: 7 }, (_, i) => shiftDate(start, i)).find(date =>
    new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) === weekday)
  if (!first || !time) return []
  return plans.flatMap(source => {
    const level = source.lesson?.level
    if (!level || plans.some(p => p.student === plan.student && p.id !== plan.id &&
      (p.title === source.title || p.scheduledChange?.title === source.title))) return []
    const durations = level === 1 ? [30, 60] : [30]
    return durations.flatMap(duration => {
      if (source.title === plan.title && level === lesson.level && duration === lesson.duration) return []
      const target = { ...newLesson(plan.subscriptionId), studentId: plan.student, instrument: source.title,
        day: weekday, time, start: first, duration: String(duration), teacher: lesson.teacher }
      const priceCents = duration === source.lesson?.duration ? source.priceCents : lessonPrice(target, null).total * 4
      if (!priceCents || ![0, 7, 14, 21].every(offset => availableScheduleTeachers(target, shiftDate(first, offset), time, null, [])
        .some(teacher => teacher.name === lesson.teacher))) return []
      return [{ subscriptionId: `${plan.subscriptionId}:${start}:${source.title}:${level}:${duration}`,
        title: source.title, level, duration, priceCents, effectiveFrom: start }]
    })
  })
}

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

  function replacements(id: string) {
    const plans = data.arrangements ?? []
    const plan = plans.find(p => p.id === id)
    return plan ? choices(plan, plans) : []
  }

  function save(action: Record<string, unknown>) {
    if (action.kind === 'migrate') {
      const plans = data.arrangements ?? []
      const plan = plans.find(p => p.id === action.id && p.student === action.student && p.subscriptionId === action.subscriptionId)
      if (!plan || !data.canWrite || !data.canEditArrangements || !plan.nextInvoice || !plan.nextPayment ||
        plan.payerId !== action.payerId || plan.methodId !== action.methodId || !billingPayers(data).some(p => p.id === plan.payerId) ||
        !data.paymentMethods?.some(m => m.id === plan.methodId && m.payerId === plan.payerId && !m.status)) throw Error('Review the subscription and payer.')
      const change = plan.scheduledChange ?? replacements(plan.id).find(item => item.subscriptionId === action.target)
      if (!change || change.subscriptionId !== action.target || change.priceCents !== action.priceCents ||
        change.effectiveFrom !== action.effectiveFrom) throw Error('Review the new subscription.')
      if (plan.scheduledChange) return read()
      const updated = { ...plan, scheduledChange: change, nextInvoice: { ...plan.nextInvoice, cents: change.priceCents },
        nextPayment: { ...plan.nextPayment, cents: change.priceCents } }
      data = { ...data, arrangements: plans.map(p => p === plan ? updated : p) }
      return read()
    }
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
  return { read, save, post, refundable, replacements }
}
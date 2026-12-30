export type Charge = {
  id: string
  student: string | null
  description: string
  recipient?: string
  studentNames?: string[]
  cents: number
  credit: number
  discount?: number
  paid: number
  due: string
  detail?: InvoiceDetail
  draft: boolean
  tuitionConflicts?: { line: number; invoice: string; draft: boolean }[]
  reference?: string
  payerId?: string
  subscriptionId?: string
  kind?: 'invoice' | 'charge'
  issuedOn?: string
  source?: 'opus1'
  sourceStatus?: string
  totalUnavailable?: boolean
  balance?: { verified: boolean; cents: number | null }
}

export type BillingTransaction = {
  id: string; charge: string; date: string; cents: number
  /** Processing fee kept with the payment; never added to the customer balance. */
  surchargeCents?: number | null
  payer?: string; reference?: string; payerId?: string; method?: string
  source?: 'opus1'; sourceStatus?: string; postedDate?: string; fundedDate?: string
  /** Only normalized, verified reasons; never raw gateway messages. */
  failureReason?: 'Insufficient funds' | 'Card expired' | 'Card declined' | 'Invalid card details' | 'Card no longer valid' | 'Processing error'
  cashHistory?: { kind: 'reversal'; originalId?: string; cashReturnVerified: false }
    | { kind: 'original'; reversalId: string }
  recordedPayment?: true
  recordedReturn?: 'full' | 'partial'
  differentActor?: boolean; originalId?: string | null; settlementVerified?: false
  receiptEligible?: boolean
}

// Historical subscription evidence is never a funding or collection instruction.
export type ReviewedPlan = {
  enrollment: string; student: string; payerName: string
  priceCents?: number; frequency?: 'Monthly plan'
}

export type SubscriptionChange = {
  subscriptionId: string; title: string; level: number; duration: number; priceCents: number; effectiveFrom: string
}

export type BillingArrangement = {
  scheduledChange?: SubscriptionChange
  id: string; subscriptionId: string; student: string; title: string; description?: string
  lesson?: { level: number; duration: number; teacher: string; regularTime: string; status: string }
  payerId?: string; methodId?: string; frequency?: string
  priceCents?: number
  nextPayment?: { cents: number; date: string }
  nextInvoice?: { cents: number; date: string }
}

export type BillingPayer = { id: string; name: string; email?: string; phone?: string; birthday?: string }
export type InvoiceService = { id: string; description: string; cents: number | null; minutes?: number }
export type SaleProduct = { id: string; name: string; cents: number; stock: number; includedFor?: string }
export type SaleOrder = { id: string; customer: string; student: string | null; guest: boolean; invoice?: string;
  lines: { product: string; quantity: number; included: boolean; cents: number }[]; collected: boolean; guestReceipt?: BillingTransaction }
export type BillingAccount = {
  outlook?: import('./contact-tuition-outlook').TuitionOutlook[]
  payerContacts?: BillingPayer[]
  additionalPayers?: BillingPayer[]
  products?: SaleProduct[]
  orders?: SaleOrder[]
  canBillTo?: boolean
  receiptPayers?: BillingPayer[]
  manualPayments?: boolean

  name: string
  students: {id: string; name: string}[]
  charges: Charge[]
  unavailable?: boolean
  detailed?: boolean
  transactions?: BillingTransaction[]
  holders?: BillingPayer[]
  paymentMethods?: { id: string; payerId: string; label: string; cardholderName?: string; status?: 'Expired' | 'Invalid' }[]
  arrangements?: BillingArrangement[]
  reviewedPlans?: ReviewedPlan[]
  nativeReviewPlans?: { student: string; enrollment: string }[]
  schoolName?: string
  schoolLogo?: string
  canAppendFields?: boolean
  canEditArrangements?: boolean
  canSelectPayer?: boolean
  canWrite: boolean
  canOpenBillingForms?: boolean
  canReadSubscriptionRates?: boolean
  partialAsOf?: string
  balancesVerified?: boolean
}

export function cents(value: string) {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) return NaN
  const [whole, fraction = ''] = value.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function validCharge(charge: Charge) {
  return typeof charge.description === 'string' && !!charge.description.trim() && charge.description.length <= 120
    && Number.isSafeInteger(charge.cents) && charge.cents > 0 && charge.cents <= 999999999
    && Number.isSafeInteger(charge.credit) && charge.credit >= 0 && charge.credit < charge.cents
    && Number.isSafeInteger(charge.discount ?? 0) && (charge.discount ?? 0) >= 0 && (charge.discount ?? 0) < charge.cents - charge.credit
    && typeof charge.draft === 'boolean' && typeof charge.due === 'string'
    && /^20\d\d-\d\d-\d\d$/.test(charge.due) && Number.isFinite(Date.parse(charge.due))
    && new Date(charge.due).toISOString().startsWith(charge.due)
}

export function remaining(c: Charge) {
  if (c.balance) return c.balance.verified && Number.isSafeInteger(c.balance.cents) ? c.balance.cents : null
  if (c.source === 'opus1' || c.totalUnavailable) return null
  return c.draft ? 0 : c.cents - c.credit - (c.discount ?? 0) - c.paid
}

export function totals(charges: Charge[], today: string, verified = true) {
  if (!verified) return { outstanding: null, overdue: null }
  let outstanding = 0
  let overdue = 0
  for (const charge of charges) {
    const balance = remaining(charge)
    if (balance === null) return { outstanding: null, overdue: null }
    outstanding += balance
    if (charge.due < today) overdue += balance
  }
  return { outstanding, overdue }
}

export function billingFigures(data: BillingAccount, charges: Charge[], day: string) {
  const asOf = data.partialAsOf
  const period = asOf ? charges.filter(c => c.due.slice(0, 7) <= asOf.slice(0, 7)) : charges
  return { ...totals(period, asOf ?? day, data.balancesVerified !== false), first: 'Outstanding', second: 'Overdue' }
}

export function invoiceDisplayStatus(invoice: Charge, today: string) {
  if (invoice.sourceStatus === 'Voided') return 'Voided'
  if (invoice.draft) return 'Draft'
  const due = remaining(invoice)
  if (due === null) return invoice.sourceStatus || 'Unavailable'
  if (due === 0 && invoice.source === 'opus1' && invoice.sourceStatus === 'Closed' && !invoice.paid) return invoice.sourceStatus
  if (due === 0) return 'Paid'
  if (invoice.due < today) return 'Overdue'
  return invoice.paid ? 'Partial' : 'Open'
}

// A single badge has a priority; filter membership can overlap.
export function matchesInvoiceStatus(invoice: Charge, status: string, today: string) {
  if (!status) return true
  if (status === 'Open' || status === 'Partial') {
    return !invoice.draft && invoice.sourceStatus !== 'Voided' && (remaining(invoice) ?? 0) > 0
      && (status === 'Open' || invoice.paid > 0)
  }
  return invoiceDisplayStatus(invoice, today) === status
}

/** A reviewed offline entry is neither a receipt nor evidence of clearance. */
export function isRecordedPayment(entry: BillingTransaction) {
  return entry.recordedPayment === true && entry.source === 'opus1' && entry.sourceStatus === 'Successful'
    && (entry.method === 'Check' || entry.method === 'Cash') && entry.cents > 0 && !entry.cashHistory
    && !entry.recordedReturn && entry.receiptEligible === false && !entry.settlementVerified
}

export function transactionStatus(entry: BillingTransaction) {
  if (entry.cashHistory) return 'Reversed'
  if (entry.recordedReturn && entry.cents < 0) return entry.recordedReturn === 'partial' ? 'Partially refunded' : 'Refunded'
  if (isRecordedPayment(entry)) return 'Recorded'
  if (isReceipt(entry)) return 'Successful'
  switch (entry.sourceStatus) {
    case 'Failed': case 'Refunded': case 'Voided': case 'Reversed': return entry.sourceStatus
    case 'Pending': case 'Processing': return 'Processing'
    case 'Partially Refunded': case 'Partially refunded': return 'Partially refunded'
    default: return 'Unverified'
  }
}

export function isReceipt(transaction: BillingTransaction) {
  if (transaction.recordedPayment || transaction.cashHistory || transaction.cents <= 0 || (transaction.sourceStatus !== undefined && transaction.sourceStatus !== 'Successful')) return false
  return transaction.receiptEligible === true || transaction.source !== 'opus1' && transaction.receiptEligible !== false
}

export function invoiceAmount(charge: Charge) {
  return charge.totalUnavailable ? null : charge.cents - charge.credit - (charge.discount ?? 0)
}

/** Cash follows the existing earliest-due allocation rule; never allocates drafts. */
export function cashAllocations(charges: Charge[], amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) return []
  let left = amount
  return charges.filter(charge => !charge.draft && (remaining(charge) ?? 0) > 0)
    .sort((a, b) => a.due.localeCompare(b.due)).flatMap(charge => {
      const balance = remaining(charge) ?? 0
      const cents = Math.min(left, balance)
      left -= cents
      return cents ? [{ charge, cents, remaining: balance - cents }] : []
    })
}

export type InvoiceDetail = {
  serviceRecipient?: { id: string; name: string } | null
  lines: { description: string; quantity: number; rate: number }[]
  fields: { label: string; value: string }[]
  message: string
}

export function validDetail(detail: InvoiceDetail, total: number) {
  const text = (value: unknown, limit: number) => typeof value === 'string' && value.trim() && value.length <= limit
  return !!detail && Array.isArray(detail.lines) && detail.lines.length > 0 && detail.lines.length <= 30
    && detail.lines.every(line => text(line?.description, 120) && Number.isSafeInteger(line.quantity)
      && line.quantity > 0 && line.quantity <= 9999 && Number.isSafeInteger(line.rate) && line.rate > 0 && line.rate <= 999999999)
    && detail.lines.reduce((sum, line) => sum + line.rate * line.quantity, 0) === total
    && Array.isArray(detail.fields) && detail.fields.length <= 10
    && detail.fields.every(field => text(field?.label, 60) && text(field.value, 200))
    && typeof detail.message === 'string' && detail.message.length <= 1000
}

// A co-holder can be linked to several accounts. Never choose one by display
// name, family grouping or list order.
export function holderBillingAccount(personId: string, students: {
  account_id?: string | null
  account_holders?: { person_id?: string; account_id?: string }[]
}[]) {
  const accounts = new Set(students.flatMap(student => (student.account_holders ?? [])
    .filter(holder => holder.person_id === personId)
    .map(holder => holder.account_id || student.account_id).filter(Boolean)))
  return accounts.size === 1 ? [...accounts][0] : null
}

export const paymentMethods = ['Cash', 'Cheque', 'Bank transfer'] as const
export type ManualPayment = {
  kind: 'record'
  discount?: number
  id: string
  student: string | null
  invoice: string | null
  cents: number
  expected: number
  method: typeof paymentMethods[number]
  date: string
  payer: string
  payerId?: string
  reference: string
  allocations: {charge: string; cents: number}[]
}

export function paymentPreview(charges: Charge[], invoice: string | null, amount: number) {
  const due = charges.filter(c => !c.draft && (remaining(c) ?? 0) > 0 && (!invoice || c.id === invoice))
    .sort((a,b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id))
  let left = Number.isSafeInteger(amount) && amount > 0 ? amount : 0
  const allocations = due.map(c => {
    const applied = Math.min(left, remaining(c) ?? 0)
    left -= applied
    return { charge: c.id, cents: applied }
  })
  return { due, allocations, expected: due.reduce((sum,c) => sum + (remaining(c) ?? 0), 0) }
}

/** Summary events use actual event dates, never an invoice due date. */
export function recentBillingActivity(charges: Charge[], transactions: BillingTransaction[] = []) {
  const invoices = charges.filter((charge): charge is Charge & { issuedOn: string } => !charge.draft && typeof charge.issuedOn === 'string').map(charge => ({
    id: `charge:${charge.id}`, invoiceId: charge.id, kind: charge.kind === 'charge' ? 'Charge' : 'Invoice',
    description: charge.description, date: charge.issuedOn,
    cents: invoiceAmount(charge),
  }))
  const receipts = new Map<string, { id: string; kind: string; description: string; date: string; cents: number }>()
  const outcomes: { id: string; invoiceId: string; kind: string; description: string; date: string; cents: number }[] = []
  const visible = new Map(charges.filter(charge => !charge.draft).map(charge => [charge.id, charge]))
  for (const transaction of transactions) {
    const invoice = visible.get(transaction.charge)
    if (!invoice) continue
    const status = transactionStatus(transaction)
    if (status === 'Recorded' && transaction.method) {
      outcomes.push({ id: `recorded:${transaction.id}`, invoiceId: invoice.id, kind: transaction.method,
        description: invoice.reference || '', date: transaction.date, cents: transaction.cents })
      continue
    }
    if (status !== 'Successful') {
      // A positive original marked refunded or reversed is not a second return.
      const kind = status === 'Failed' ? 'Payment failed'
        : transaction.cents >= 0 ? null
        : status === 'Reversed' ? (transaction.cashHistory ? 'Cash reversal' : 'Payment reversed')
        : status === 'Refunded' ? 'Refund' : status === 'Partially refunded' ? 'Partial refund' : null
      if (!kind) continue
      const description = (status === 'Failed' && transaction.failureReason) || invoice.reference || ''
      outcomes.push({ id: `outcome:${transaction.id}:${invoice.id}`, invoiceId: invoice.id, kind,
        description, date: transaction.date, cents: transaction.cents })
      continue
    }
    const prior = receipts.get(transaction.id)
    if (prior) prior.cents += transaction.cents
    else receipts.set(transaction.id, { id: `payment:${transaction.id}`, kind: 'Payment received',
      description: paymentMethodLabel(transaction.method || ''), date: transaction.date, cents: transaction.cents })
  }
  return [...invoices, ...receipts.values(), ...outcomes]
    .filter(event => Number.isFinite(Date.parse(event.date)))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id))
    .slice(0, 3)
}

export function paymentMethodLabel(method: string) {
  return method === 'Cheque' ? 'Check' : method
}

// Invoice attribution never populates payment contacts or changes account scope.
export function invoiceRecipient(data: BillingAccount, invoice: Charge) {
  return invoice.recipient || invoice.detail?.serviceRecipient?.name || billingPayers(data).find(p => p.id === invoice.payerId)?.name
    || (invoice.source ? 'Unavailable' : data.name)
}

export function invoiceStudents(data: BillingAccount, invoice?: Charge) {
  return invoice?.studentNames?.join(', ') || (invoice?.student
    ? data.students.find(s => s.id === invoice.student)?.name || 'Former student' : undefined)
}

export function invoiceCaption(invoice: Charge) {
  return invoice.source && invoice.reference && invoice.description !== invoice.reference
    ? `${invoice.reference} · ${invoice.description}` : invoice.description
}

export function billingPayers(data: BillingAccount) {
  return [...(data.holders ?? []), ...(data.additionalPayers ?? [])].map(payer => {
    const contact = data.payerContacts?.find(person => person.id === payer.id)
    return contact ? { ...payer, email: payer.email ?? contact.email, phone: payer.phone ?? contact.phone } : payer
  })
}

/** Only one unambiguous arrangement may preselect a card. Never use the first family card. */
export function paymentAssignment(data: BillingAccount, due: Charge[]) {
  const targets = due.map(charge => {
    const matches = data.arrangements?.filter(a => a.student === charge.student && a.subscriptionId === charge.subscriptionId)
    const arrangement = matches?.length === 1 ? matches[0] : undefined
    const payerId = arrangement?.payerId ?? charge.payerId
    const card = data.paymentMethods?.find(c => c.id === arrangement?.methodId && c.payerId === payerId)
    return { payerId, methodId: card?.id }
  })
  const first = targets[0]
  const mixed = targets.length > 1 && targets.some(t => !t.payerId || t.payerId !== first.payerId || t.methodId !== first.methodId)
  return { mixed, payerId: mixed ? undefined : first?.payerId, methodId: mixed ? undefined : first?.methodId }
}

export function saleDue(data: BillingAccount, order: SaleOrder) {
  if (order.invoice) {
    const charge = data.charges.find(c => c.id === order.invoice)
    return charge ? remaining(charge) : null
  }
  return order.lines.reduce((sum, line) => sum + line.cents * line.quantity, 0) - (order.guestReceipt?.cents ?? 0)
}

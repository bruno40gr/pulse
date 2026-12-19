export type Charge = {
  id: string
  student: string | null
  description: string
  cents: number
  credit: number
  paid: number
  due: string
  detail?: InvoiceDetail
  draft: boolean
}

export type BillingAccount = {
  name: string
  students: {id: string; name: string}[]
  charges: Charge[]
  unavailable?: boolean
  detailed?: boolean
  manualPayments?: boolean
  // Optional display data only. Never infer a subscription payer from the account holder.
  arrangements?: {
    enrollmentId: string
    studentId: string
    payer: string
    methodLabel: string
    frequency: string
    nextCharge?: { cents: number; date: string }
  }[]
  transactions?: {method?: ManualPayment['method']; payer?: string; reference?: string; id: string; charge: string; date: string; cents: number}[]
  canWrite: boolean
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
    && typeof charge.draft === 'boolean' && typeof charge.due === 'string'
    && /^20\d\d-\d\d-\d\d$/.test(charge.due) && Number.isFinite(Date.parse(charge.due))
    && new Date(charge.due).toISOString().startsWith(charge.due)
}

export function remaining(c: Charge) {
  return c.draft ? 0 : c.cents - c.credit - c.paid
}

export function totals(charges: Charge[], today: string) {
  let outstanding = 0
  let overdue = 0
  for (const charge of charges) {
    outstanding += remaining(charge)
    if (charge.due < today) overdue += remaining(charge)
  }
  return { outstanding, overdue }
}

export type InvoiceDetail = {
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
  id: string
  student: string | null
  invoice: string | null
  cents: number
  expected: number
  method: typeof paymentMethods[number]
  date: string
  payer: string
  reference: string
  allocations: {charge: string; cents: number}[]
}

export function paymentPreview(charges: Charge[], invoice: string | null, amount: number) {
  const due = charges.filter(c => remaining(c) > 0 && (!invoice || c.id === invoice))
    .sort((a,b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id))
  let left = Number.isSafeInteger(amount) && amount > 0 ? amount : 0
  const allocations = due.map(c => {
    const applied = Math.min(left, remaining(c))
    left -= applied
    return { charge: c.id, cents: applied }
  })
  return { due, allocations, expected: due.reduce((sum,c) => sum + remaining(c), 0) }
}

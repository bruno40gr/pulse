import { accountPayers, createFamilyPreview } from './academy-family-preview'
import { remaining, totals, validCharge, validDetail, type BillingAccount, type Charge } from '../contact-billing'

/** Explicitly injected localhost fixtures. Never imported by an operational route. */
export function createContactBillingReview(): BillingAccount {
  const seed = createFamilyPreview()
  const account = seed.accounts.find(item => item.id === 'preview:kim')
  if (!account) throw Error('Existing family review account is missing')
  const students = seed.students.filter(student => account.studentIds.includes(student.id))
  const holders = accountPayers(seed, account).filter(person => !students.some(student => student.id === person.id))
  const methods = seed.cards.filter(card => card.accountId === account.id)
  const learner = students.find(student => student.id === 'preview:sophie')
  if (!learner || holders.length < 2) throw Error('Existing family review relationships are missing')
  const subscription = learner.enrollments[0]
  if (!subscription) throw Error('Existing review subscription is missing')
  const charges: Charge[] = [
    { id: 'review:nov', reference: 'INV-1043', description: 'November tuition', due: '2026-11-10', issuedOn: '2026-11-01', paid: 0 },
    { id: 'review:oct', reference: 'INV-1042', description: 'October tuition', due: '2026-10-10', issuedOn: '2026-10-01', paid: 18000 },
    { id: 'review:sep', reference: 'INV-1041', description: 'September tuition', due: '2026-09-10', issuedOn: '2026-09-01', paid: 18000 },
    { id: 'review:aug', reference: 'INV-1040', description: 'August tuition', due: '2026-08-10', issuedOn: '2026-08-01', paid: 18000 },
  ].map(item => ({ ...item, student: learner.id, subscriptionId: subscription.id, payerId: holders[0].id,
    cents: 18000, credit: 0, draft: false, detail: { lines: [{ description: item.description, quantity: 1, rate: 18000 }], fields: [], message: '' } }))
  return {
    name: holders.map(holder => holder.name).join(' & '), schoolName: 'Headliner Music Academy',
    holders, paymentMethods: methods.map(method => ({ id: method.id, payerId: method.payerId, label: method.label })),
    students: students.map(student => ({ id: student.id, name: `${student.firstName} ${student.lastName}` })),
    charges, detailed: true, canWrite: true, canSelectPayer: true, canEditArrangements: true,
    transactions: [
      { id: 'review:receipt:oct', charge: 'review:oct', date: '2026-10-01', cents: 18000, payerId: holders[0].id, method: methods[0]?.label },
      { id: 'review:receipt:sep:cash', charge: 'review:sep', date: '2026-09-03', cents: 8000, payerId: holders[1].id, method: 'Cash' },
      { id: 'review:receipt:sep:card', charge: 'review:sep', date: '2026-09-01', cents: 10000, payerId: holders[0].id, method: methods[0]?.label },
      { id: 'review:receipt:aug', charge: 'review:aug', date: '2026-08-01', cents: 18000, payerId: holders[0].id, method: methods[0]?.label },
    ],
    arrangements: students.flatMap(student => student.enrollments.map((enrollment, index) => {
      const holder = holders[index % holders.length]
      return { id: `arrangement:${enrollment.id}`, subscriptionId: enrollment.id, student: student.id,
        title: enrollment.program, description: `${enrollment.service} · ${enrollment.duration} min`,
        payerId: holder.id, methodId: methods.find(method => method.payerId === holder.id)?.id,
        frequency: 'Monthly', nextInvoice: { cents: enrollment.amountMinor * 4, date: '2026-12-01' } }
    })),
  }
}

/** In-memory adapter only. It cannot reach a server or payment provider. */
export function applyContactBillingReview(data: BillingAccount, action: Record<string, unknown>): BillingAccount {
  if (action.kind === 'arrangement') {
    const method = data.paymentMethods?.find(item => item.id === action.methodId && item.payerId === action.payerId)
    if (!method || !data.arrangements?.some(item => item.id === action.id)) throw Error('Choose a payer and their payment method.')
    return { ...data, arrangements: data.arrangements.map(item => item.id === action.id ? { ...item, payerId: method.payerId, methodId: method.id } : item) }
  }
  if (action.kind === 'create') {
    const charge = { ...action, paid: 0 } as unknown as Charge
    if (!validCharge(charge) || !charge.detail || !validDetail(charge.detail, charge.cents)
      || (charge.student && !data.students.some(student => student.id === charge.student))
      || !data.holders?.some(holder => holder.id === charge.payerId)) throw Error('Check invoice details.')
    if (data.charges.some(item => item.id === charge.id)) return data
    return { ...data, charges: [{ ...charge, reference: `INV-${1044 + data.charges.length - 4}`, issuedOn: new Date().toISOString().slice(0, 10) }, ...data.charges] }
  }
  if (action.kind === 'issue') return { ...data, charges: data.charges.map(charge => charge.id === action.id ? { ...charge, draft: false } : charge) }
  if (action.kind === 'cash') {
    if (data.transactions?.some(item => item.id === action.id)) return data
    const charges = data.charges.filter(charge => !action.student || charge.student === action.student)
    const owed = totals(charges, '2026-12-17').outstanding
    if (!Number.isSafeInteger(action.cents) || Number(action.cents) <= 0 || Number(action.cents) > owed || owed !== action.expected) throw Error('Billing changed. Review the balance.')
    let left = Number(action.cents)
    const payments = charges.filter(charge => remaining(charge) > 0).sort((a, b) => a.due.localeCompare(b.due)).flatMap(charge => {
      const cents = Math.min(left, remaining(charge)); left -= cents
      return cents ? [{ id: String(action.id), charge: charge.id, date: new Date().toISOString(), cents, method: 'Cash' }] : []
    })
    return { ...data, charges: data.charges.map(charge => ({ ...charge, paid: charge.paid + payments.filter(item => item.charge === charge.id).reduce((sum, item) => sum + item.cents, 0) })), transactions: [...payments, ...(data.transactions || [])] }
  }
  throw Error('Unsupported local action.')
}
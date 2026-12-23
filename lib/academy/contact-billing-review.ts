import { accountPayers, createFamilyPreview, previewContacts } from './academy-family-preview'
import { saleDue, type SaleOrder, billingPayers, cashAllocations, paymentPreview, paymentMethods, totals, validCharge, validDetail, type BillingAccount, type Charge } from '../contact-billing'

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
    payerContacts: previewContacts(seed).filter(p => !seed.students.some(st => st.id === p.id)).map(p => ({
      id: p.id, name: `${p.firstName} ${p.lastName}`.trim(), email: p.email, phone: p.phone,
    })),
    products: [
      { id: 'workbook', name: 'Piano workbook · Level 1', cents: 2500, stock: 8, includedFor: learner.id },
      { id: 'theory', name: 'Theory workbook', cents: 2500, stock: 10 },
      ...['S', 'M', 'L'].map(size => ({ id: `shirt-${size}`, name: `Academy T-shirt · ${size}`, cents: 3000, stock: 4 })),
    ], orders: [],
    holders, paymentMethods: methods.map(method => ({ id: method.id, payerId: method.payerId, label: method.label })),
    students: students.map(student => ({ id: student.id, name: `${student.firstName} ${student.lastName}` })),
    charges, canAppendFields: true, manualPayments: true, detailed: true, canWrite: true, canSelectPayer: true, canEditArrangements: true,
    transactions: [
      { id: 'review:receipt:oct', charge: 'review:oct', date: '2026-10-01', cents: 18000, payerId: holders[0].id, method: methods[0]?.label },
      { id: 'review:receipt:sep:cash', charge: 'review:sep', date: '2026-09-03', cents: 8000, payerId: holders[1].id, method: 'Cash' },
      { id: 'review:receipt:sep:card', charge: 'review:sep', date: '2026-09-01', cents: 10000, payerId: holders[0].id, method: methods[0]?.label },
      { id: 'review:receipt:aug', charge: 'review:aug', date: '2026-08-01', cents: 18000, payerId: holders[0].id, method: methods[0]?.label },
    ],
    arrangements: students.flatMap(student => student.enrollments.map((enrollment, index) => {
      const holder = holders[index % holders.length]
      return { id: `arrangement:${enrollment.id}`, subscriptionId: enrollment.id, student: student.id,
        lesson: { level: enrollment.level, duration: enrollment.duration, teacher: enrollment.teacher,
          regularTime: `${enrollment.day} at ${enrollment.time}`, status: enrollment.lifecycle || enrollment.status },
        title: enrollment.program, description: `${enrollment.service} · ${enrollment.duration} min`,
        payerId: holder.id, methodId: methods.find(method => method.payerId === holder.id)?.id,
        frequency: 'Monthly', priceCents: enrollment.amountMinor * 4,
        nextInvoice: { cents: enrollment.amountMinor * 4, date: '2027-01-01' },
        nextPayment: { cents: enrollment.amountMinor * 4, date: student.id === learner.id ? (index === 0 ? '2027-01-05' : '2027-01-10') : '2027-01-08' } }
    })),
  }
}

/** In-memory adapter only. It cannot reach a server or payment provider. */
export function applyContactBillingReview(data: BillingAccount, action: Record<string, unknown>): BillingAccount {
  if (!data.canWrite) throw Error('Billing changes are unavailable.')
  if (action.kind === 'append-field') {
    const invoice = data.charges.find(c => c.id === action.id)
    const { label, value } = action
    if (!data.canAppendFields || !invoice?.detail || invoice.draft || invoice.source || typeof label !== 'string' || typeof value !== 'string') throw Error('Invoice unavailable.')
    const fields = invoice.detail.fields
    const field = { label: label.trim(), value: value.trim() }
    if (fields.some(f => f.label === field.label && f.value === field.value)) return data
    if (fields.length !== action.expected) throw Error('Invoice changed. Reopen the invoice.')
    const detail = { ...invoice.detail, fields: [...fields, field] }
    if (!validDetail(detail, invoice.cents)) throw Error('Check the custom field.')
    return { ...data, charges: data.charges.map(c => c === invoice ? { ...c, detail } : c) }
  }
  if (action.kind === 'sale') {
    const { id, student, quantities, guest, payerId, due } = action
    const learner = data.students.find(st => st.id === student)
    if (typeof id !== 'string' || !id || !data.orders || !data.products || !Array.isArray(quantities)
      || quantities.length !== data.products.length || !quantities.every(n => Number.isSafeInteger(n) && n >= 0)
      || !quantities.some(Boolean) || typeof due !== 'string' || (student === null ? typeof guest !== 'string' || !guest.trim() : !learner)) throw Error('Check the order.')
    const customer = learner?.name ?? String(guest).trim()
    const prior = data.orders.find(o => o.id === id)
    if (prior) {
      if (prior.student !== student || prior.customer !== customer || data.products.some((p,i) => quantities[i] !==
        prior.lines.filter(l => l.product === p.id).reduce((n,l) => n + l.quantity, 0))) throw Error('Order changed.')
      return data
    }
    const order: SaleOrder = { id, customer, student: learner?.id ?? null, guest: !learner, lines: [], collected: false }
    const lines = []
    const products = data.products.map((product, i) => {
      let quantity = quantities[i]
      if (quantity > product.stock) throw Error('Stock changed. Review the order.')
      if (quantity && learner && product.includedFor === learner.id && !data.orders?.some(o => o.student === student && o.lines.some(l => l.product === product.id && l.included))) {
        order.lines.push({ product: product.id, quantity: 1, cents: 0, included: true })
        quantity--
      }
      if (quantity) order.lines.push({ product: product.id, quantity, cents: product.cents, included: false })
      return { ...product, stock: product.stock - quantities[i] }
    })
    for (const line of order.lines) {
      const product = products.find(p => p.id === line.product)
      if (product && !line.included) lines.push({ description: product.name, rate: line.cents, quantity: line.quantity })
    }
    if (action.expected !== order.lines.reduce((sum,l) => sum + l.quantity * l.cents, 0)) throw Error('Price or inclusion changed. Review the order.')
    let next = data
    if (learner && lines.length) {
      order.invoice = `sale:${id}`
      next = applyContactBillingReview(data, { kind: 'create', id: order.invoice, student, payerId, due, draft: false, description: lines[0].description,
        credit: 0, cents: lines.reduce((n,l) => n + l.quantity * l.rate, 0), detail: { lines, fields: [], message: '' } })
    }
    return { ...next, products, orders: [order, ...data.orders] }
  }
  if (action.kind === 'collect-order' || action.kind === 'guest-payment') {
    const order = data.orders?.find(o => o.id === action.orderId)
    if (!order) throw Error('Order unavailable.')
    const owed = saleDue(data, order)
    if (action.kind === 'collect-order') {
      if (owed !== 0) throw Error('Payment outstanding.')
      return { ...data, orders: data.orders?.map(o => o === order ? { ...o, collected: true } : o) }
    }
    if (!order.guest || !owed || action.cents !== owed || action.invoice !== order.id) throw Error('Check the guest balance.')
    const checked = applyContactBillingReview({ ...data, charges: [{ id: order.id, student: null, description: order.customer,
      cents: owed, paid: 0, credit: 0, draft: false, due: String(action.date) }], transactions: [] }, { ...action, kind: 'record' })
    return { ...data, orders: data.orders?.map(o => o === order ? { ...o, guestReceipt: checked.transactions?.[0] } : o) }
  }
  if (action.kind === 'payer' || action.kind === 'method' || action.kind === 'remove-method') {
    if (!data.payerContacts || !data.canEditArrangements || typeof action.id !== 'string' || !action.id.trim()) throw Error('Changes unavailable.')
    const payers = billingPayers(data)
    if (action.kind === 'payer') {
      const { id, firstName, lastName, email, phone, birthday } = action
      const existing = data.payerContacts.find(p => p.id === id)
      if (payers.some(p => p.id === id)) throw Error('Payer already added.')
      if (!existing && (typeof firstName !== 'string' || !firstName.trim() || typeof lastName !== 'string' || !lastName.trim()
        || typeof email !== 'string' || typeof phone !== 'string' || typeof birthday !== 'string')) throw Error('Check contact details.')
      const payer = existing ?? { id, name: `${firstName} ${lastName}`.trim(), email: String(email).trim(), phone: String(phone).trim(), birthday: String(birthday) }
      if (!existing && [...payers, ...data.payerContacts].some(p => p.name.toLowerCase() === payer.name.toLowerCase()
        || payer.email && p.email?.toLowerCase() === payer.email.toLowerCase())) throw Error('Select the existing contact.')
      return { ...data, additionalPayers: [...(data.additionalPayers ?? []), payer] }
    }
    const methods = data.paymentMethods ?? []
    if (action.kind === 'remove-method') {
      if (data.arrangements?.some(a => a.methodId === action.id)) throw Error('Change the subscription payment method first.')
      return { ...data, paymentMethods: methods.filter(m => m.id !== action.id) }
    }
    const { id, cardholderName, payerId, preset } = action
    if (!payers.some(p => p.id === payerId) || typeof payerId !== 'string' || typeof cardholderName !== 'string' || !cardholderName.trim()
      || action.authorized !== true || (preset !== 'visa' && preset !== 'mastercard')) throw Error('Check the payer and card authorization.')
    const label = preset === 'visa' ? 'Visa ···· 1111' : 'Mastercard ···· 2222'
    if (methods.some(m => m.id === id || m.payerId === payerId && m.label === label)) throw Error('Card already saved.')
    return { ...data, paymentMethods: [...methods, { id, payerId, label, cardholderName: cardholderName.trim() }] }
  }
  if (action.kind === 'record') {
    const { id, student, invoice, cents, expected, method, date, payer, reference, allocations } = action
    if (typeof id !== 'string' || !id.trim() || !paymentMethods.includes(method as typeof paymentMethods[number])
      || typeof payer !== 'string' || !payer.trim() || payer.length > 120
      || typeof reference !== 'string' || reference.length > 100 || method === 'Cash' && reference
      || typeof date !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date))
      || !new Date(date).toISOString().startsWith(date) || date > new Date().toISOString().slice(0, 10)
      || student !== null && !data.students.some(item => item.id === student)
      || invoice !== null && !data.charges.some(item => item.id === invoice)
      || !Number.isSafeInteger(cents) || Number(cents) <= 0 || !Array.isArray(allocations)
      || data.balancesVerified === false) throw Error('Check the payment details.')
    const prior = data.transactions?.filter(item => item.id === id) ?? []
    if (prior.length) {
      if (prior.reduce((sum, item) => sum + item.cents, 0) !== cents
        || prior.some(item => item.method !== method || item.payer !== payer.trim() || item.date !== date || item.reference !== reference.trim())
        || JSON.stringify(prior.map(item => ({ charge: item.charge, cents: item.cents }))) !== JSON.stringify(allocations)) throw Error('Payment ID already has different details.')
      return data
    }
    const charges = data.charges.filter(item => !student || item.student === student)
    if (charges.some(item => item.balance?.verified === false || item.source === 'opus1')) throw Error('Billing is unverified.')
    const preview = paymentPreview(charges, invoice as string | null, Number(cents))
    if (preview.expected !== expected || Number(cents) > preview.expected
      || JSON.stringify(preview.allocations.filter(item => item.cents > 0)) !== JSON.stringify(allocations)) throw Error('Billing changed. Review the balance.')
    const payments = preview.allocations.filter(item => item.cents > 0).map(item => ({ ...item, id, date, method: String(method), payer: payer.trim(), reference: reference.trim() }))
    return { ...data, charges: data.charges.map(item => ({ ...item, paid: item.paid + payments.filter(p => p.charge === item.id).reduce((sum, p) => sum + p.cents, 0) })), transactions: [...payments, ...(data.transactions ?? [])] }
  }
  if (action.kind === 'arrangement') {
    const method = data.paymentMethods?.find(item => item.id === action.methodId && item.payerId === action.payerId)
    if (!method || method.status || !billingPayers(data).some(p => p.id === method.payerId)
      || !data.arrangements?.some(item => item.id === action.id)) throw Error('Choose a payer and their payment method.')
    return { ...data, arrangements: data.arrangements.map(item => item.id === action.id ? { ...item, payerId: method.payerId, methodId: method.id } : item) }
  }
  if (action.kind === 'create') {
    const charge = { ...action, paid: 0 } as unknown as Charge
    if (!validCharge(charge) || !charge.detail || !validDetail(charge.detail, charge.cents)
      || (charge.student && !data.students.some(student => student.id === charge.student))
      || !billingPayers(data).some(holder => holder.id === charge.payerId)) throw Error('Check invoice details.')
    const previous = data.charges.find(item => item.id === charge.id)
    if (previous) {
      const same = previous.student === charge.student && previous.description === charge.description
        && previous.cents === charge.cents && previous.credit === charge.credit && previous.discount === charge.discount && previous.due === charge.due
        && previous.payerId === charge.payerId && (!charge.draft || previous.draft)
        && JSON.stringify(previous.detail) === JSON.stringify(charge.detail)
      if (!same) throw Error('Invoice ID already has different details.')
      return data
    }
    return { ...data, charges: [{ ...charge, reference: `INV-${1044 + data.charges.length - 4}`, issuedOn: new Date().toISOString().slice(0, 10) }, ...data.charges] }
  }
  if (action.kind === 'issue') {
    if (!data.charges.some(charge => charge.id === action.id)) throw Error('Choose an existing invoice.')
    return { ...data, charges: data.charges.map(charge => charge.id === action.id ? { ...charge, draft: false } : charge) }
  }
  if (action.kind === 'cash') {
    if (typeof action.id !== 'string' || !action.id.trim()
      || action.student !== null && !data.students.some(student => student.id === action.student)) throw Error('Choose a valid payment and student.')
    const prior = data.transactions?.filter(item => item.id === action.id) ?? []
    if (prior.length) {
      if (prior.reduce((sum, item) => sum + item.cents, 0) !== action.cents
        || prior.some(item => item.method !== 'Cash'
          || action.student && data.charges.find(charge => charge.id === item.charge)?.student !== action.student)) {
        throw Error('Payment ID already has different details.')
      }
      return data
    }
    const charges = data.charges.filter(charge => !action.student || charge.student === action.student)
    const owed = totals(charges, '2026-12-17', data.balancesVerified !== false).outstanding
    if (!Number.isSafeInteger(action.cents) || Number(action.cents) <= 0 || owed === null || Number(action.cents) > owed || owed !== action.expected) throw Error('Billing changed. Review the balance.')
    const payments = cashAllocations(charges, Number(action.cents)).map(({ charge, cents }) =>
      ({ id: String(action.id), charge: charge.id, date: new Date().toISOString(), cents, method: 'Cash' }))
    return { ...data, charges: data.charges.map(charge => ({ ...charge, paid: charge.paid + payments.filter(item => item.charge === charge.id).reduce((sum, item) => sum + item.cents, 0) })), transactions: [...payments, ...(data.transactions || [])] }
  }
  throw Error('Unsupported local action.')
}
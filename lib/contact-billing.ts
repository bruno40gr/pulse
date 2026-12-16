export type Charge = {
  id: string
  student: string | null
  description: string
  cents: number
  credit: number
  paid: number
  due: string
  draft: boolean
}

export type BillingAccount = {
  name: string
  students: {id: string; name: string}[]
  charges: Charge[]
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

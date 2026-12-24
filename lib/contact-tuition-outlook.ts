import { cents, type ReviewedPlan } from './contact-billing'
import { estimateTuition } from './contact-subscription-rate'
import { durationRates, selection, serviceDurationRates, serviceDurations, serviceHasOwnPrice, type SetupRecord } from './school-setup-content'

type Period = { start: string; end: string; issue: string; total: number | null; covered: boolean }
type Enrollment = {
  student: string; enrollment: string; title: string; format: string; planName: string
  service: string | null; plan: string | null; minutes: string | null
  lessons: number; length: number | null; complete: boolean
  terms: { rate: number; basis: string; cadence: string; start: string; end: string | null; period: Period | null } | null
}
type Input = {
  tenant: string; account: string; month: string; services: SetupRecord[]; plans: SetupRecord[]
  subscriptions: Enrollment[]
}
export type TuitionOutlook = {
  student: string; enrollment: string; title: string
  rate?: number; unit?: string; month?: string; lessons?: number; estimate?: number
  issue?: string; verifiedTotal?: number; reference?: number; provisional?: boolean
}
const valid = (amount: number) => Number.isSafeInteger(amount) && amount >= 0 && amount <= 999999999
const unit = (basis: string, cadence: string) => basis === 'Per scheduled lesson' ? 'lesson'
  : cadence === 'Monthly' ? 'month' : cadence === 'Weekly' ? 'week' : 'two weeks'

function project(input: Input, sub: Enrollment): TuitionOutlook {
  const row = { student: sub.student, enrollment: sub.enrollment, title: sub.title }
  const terms = sub.terms
  if (terms) {
    const period = terms.period
    const verified = period && !period.covered && period.total !== null && valid(period.total)
      ? { issue: period.issue, verifiedTotal: period.total } : {}
    return { ...row, rate: terms.rate, unit: unit(terms.basis, terms.cadence), ...verified }
  }

  // An unassigned school rate can illustrate lesson cost, never establish a contract.
  if (sub.format !== 'private') return row
  const services = input.services.filter(s => sub.service ? s.id === sub.service :
    s.values.name.trim().toLowerCase() === sub.title.trim().toLowerCase())
  if (services.length !== 1) return row
  const service = services[0].values
  const minutes = Number(sub.minutes ?? sub.length)
  if (!selection(service.formats).includes('private') || !serviceDurations(service).includes(minutes) ||
      !selection(service.scheduling).includes('Recurring appointments')) return row
  const links = selection(service.planIds)
  if (!Array.isArray(links) || (sub.plan && links.length && !links.includes(sub.plan))) return row
  const candidates = input.plans.filter(p => p.values.kind === 'Subscription' && p.values.cadence === 'Monthly' &&
    (sub.plan ? sub.plan === p.id : !links.length || links.includes(p.id)))
  if (candidates.length !== 1) return row
  const plan = candidates[0].values
  const provisional = !sub.plan
  if (plan.basis === 'Fixed amount') {
    const rate = cents(plan.price)
    return !provisional && !serviceHasOwnPrice(service) && !plan.durationPrices && valid(rate)
      ? { ...row, rate, unit: 'month' } : row
  }
  if (plan.basis !== 'Per scheduled lesson') return row
  const own = serviceHasOwnPrice(service)
  const rates = own ? serviceDurationRates(service) : durationRates(plan)
  const priceTable = (own ? service : plan).durationPrices
  if (!own && !priceTable && valid(cents(plan.price))) rates.push({ minutes, price: plan.price })
  else if (!priceTable || !Array.isArray(JSON.parse(priceTable)) || JSON.parse(priceTable).length !== rates.length) return row
  const matching = rates.filter(r => r.minutes === minutes)
  if (matching.length !== 1) return row
  const rate = cents(matching[0].price)
  if (!valid(rate)) return row
  const price = { ...row, rate, unit: 'lesson', provisional }
  if (!sub.complete || !sub.lessons || sub.length !== minutes) return price
  const estimate = estimateTuition({ amountCents: rate, unit: 'scheduledLesson', basis: plan.basis,
    cadence: plan.cadence, firstPeriod: plan.first }, {
    cycleStart: input.month, serviceStart: input.month, totalLessons: sub.lessons,
  })
  return estimate ? { ...price, month: input.month, lessons: sub.lessons, estimate: estimate.tuitionCents } : price
}

export function tuitionOutlook(input: Input, tenant: string, account: string, history: ReviewedPlan[] = []) {
  if (input.tenant !== tenant || input.account !== account || !/^20\d\d-(0[1-9]|1[012])-01$/.test(input.month) ||
      !Array.isArray(input.subscriptions) || new Set(input.subscriptions.map(s => s.enrollment)).size !== input.subscriptions.length)
    throw Error('Invalid subscription scope')
  return input.subscriptions.map(sub => {
    let row: TuitionOutlook
    try { row = project(input, sub) } catch {
      return { student: sub.student, enrollment: sub.enrollment, title: sub.title }
    }
    // Historical prices may explain a difference, never fill an absent native rate.
    const prior = history.filter(h => h.enrollment === sub.enrollment && h.student === sub.student)
    if (prior.length === 1 && prior[0].priceCents !== undefined && row.rate !== undefined &&
        prior[0].priceCents !== row.rate) row.reference = prior[0].priceCents
    return row
  })
}

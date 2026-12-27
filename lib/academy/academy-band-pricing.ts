import { lessonRatesFor, ownPriceChoices, durationRates, evaluateDiscount, pricingName, serviceDurations, serviceDurationRates, serviceHasOwnPrice, type SetupRecord, type SetupDiscount, type DiscountPolicy, type DiscountFacts } from '@/components/academy/content-studio-prototype/school-setup/setup-content'
import type { ExplorerPerson } from './event-explorer'

export type BandPrice = {
  planId: string; serviceId: string; label: string; unit: string; recurring: boolean;
  baseAmount: string; amount: string; discountIds: string[];
}
export function bandPricingPlans(services: SetupRecord[], plans: SetupRecord[]) {
  return services.filter(service => /\b(band|ensemble)\b/i.test(service.values.name)).flatMap(service => {
    let ids: string[] = []
    try { const parsed: unknown = JSON.parse(service.values.planIds || '[]'); ids = Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [] } catch { /* No configured link. */ }
    return plans.filter(plan => ids.includes(plan.id)).flatMap(plan => {
      const rates = bandPlanRates(plan, service)
      if (!rates.length) return []
      const length = rates.length === 1 && rates[0].minutes ? ` · ${rates[0].minutes} min` : ''
      const display = { ...plan.values }
      delete display.formatDurationPrices
      const label = pricingName({ ...display, price: rates[0].price, durationPrices: JSON.stringify(rates) })
      return [{ key: JSON.stringify([service.id, plan.id]), service, plan, rates, label: `${service.values.name}${length} · ${label}` }]
    })
  })
}
export function bandDiscountFacts(student: ExplorerPerson, people: ExplorerPerson[]): DiscountFacts {
  return {
    familyStudents: String(people.filter(person => (person.accountId || person.id) === (student.accountId || student.id) && person.enrolled && !person.roles.some(role => ['Parent', 'Account holder'].includes(role))).length),
    activeEnrollments: student.subscriptions ? String(student.subscriptions.filter(subscription => subscription.status === 'active').length) : undefined,
    status: 'pending',
  }
}
export function quoteBandPrice(service: SetupRecord, plan: SetupRecord, rate: string, discounts: SetupDiscount[], policy: DiscountPolicy): BandPrice {
  const values = plan.values
  if (!rate.trim() || !Number.isFinite(Number(rate)) || Number(rate) <= 0) throw new Error('Set a valid price on the band service pricing model.')
  const recurring = values.kind === 'Subscription'
  const cadence = (values.cadence || '').toLowerCase()
  const perSession = values.basis === 'Per scheduled lesson'
  const unit = recurring ? perSession ? `per session · billed ${cadence}` : `flat fee · billed ${cadence}` : values.kind === 'Single lesson' ? 'per session' : `${values.kind.toLowerCase()} · ${values.visits} sessions`
  const base = Math.round(Number(rate) * 100)
  const apply = (amount: number, discount: SetupDiscount) => Math.max(0, amount - (discount.unit === '%' ? Math.round(amount * Number(discount.amount) / 100) : Math.round(Number(discount.amount) * 100)))
  const selected = policy.combination === 'best' ? [...discounts].sort((a, b) => apply(base, a) - apply(base, b)).slice(0, 1) : [...discounts].sort((a, b) => a.unit === b.unit ? 0 : (a.unit === '%') === (policy.order === 'percentage-first') ? -1 : 1)
  const total = selected.reduce(apply, base)
  if (total <= 0) throw new Error('The selected discounts leave no payable amount. Choose another discount.')
  return { planId: plan.id, serviceId: service.id, label: values.name || values.kind, unit, recurring, baseAmount: (base / 100).toFixed(2), amount: (total / 100).toFixed(2), discountIds: selected.map(discount => discount.id) }
}
export function bandPlanRates(plan: SetupRecord, service?: SetupRecord): { minutes: number | null; price: string }[] {
  if (!service) return durationRates(plan.values)
  const values = service.values
  const own = serviceHasOwnPrice(values)
  const scheduled = plan.values.kind === 'Subscription' && plan.values.basis === 'Per scheduled lesson'
  const lengths = serviceDurations(values)
  const valid = (price: string) => /^\d+(\.\d{1,2})?$/.test(price) && Number(price) > 0
  try {
    if (values.formats) {
      const formats: unknown = JSON.parse(values.formats)
      if (!Array.isArray(formats) || !formats.includes('group')) return []
    }
    if (values.durations !== undefined && !lengths.length) return []
    if (own && !scheduled && plan.values.kind !== 'Single lesson') return []
    if (values.ownPrice != null && !ownPriceChoices.includes(values.ownPrice)) return []
    if (!own && values.formatDurationPrices !== undefined) return []
    const source = own ? values : plan.values
    if (source.formatDurationPrices !== undefined && plan.values.kind === 'Subscription') {
      if (!scheduled) return []
      const rows = lessonRatesFor(source, 'group')
      return rows.filter(row => valid(row.price) && lengths.includes(row.minutes))
    }
    if (!own && !(scheduled && plan.values.durationPrices)) {
      const price = plan.values.price
      if (!valid(price)) return []
      return (scheduled || plan.values.kind === 'Single lesson') && lengths.length
        ? lengths.map(minutes => ({ minutes, price })) : [{ minutes: null, price }]
    }
    // A missing or damaged duration table must never fall back to the plan's headline price.
    const raw: unknown = JSON.parse((own ? values : plan.values).durationPrices)
    const rows = own ? serviceDurationRates(values) : durationRates(plan.values)
    if (!Array.isArray(raw) || raw.length !== rows.length || new Set(rows.map(row => row.minutes)).size !== rows.length) return []
    if (own && (!lengths.length || rows.length !== lengths.length || rows.some(row => !lengths.includes(row.minutes)))) return []
    if (rows.some(row => !valid(row.price) || row.minutes < 5 || row.minutes > 480)) return []
    return rows.filter(row => !lengths.length || lengths.includes(row.minutes))
  } catch { return [] }
}
export function eligibleBandDiscounts(discounts: SetupDiscount[], students: ExplorerPerson[], people: ExplorerPerson[], date: string) {
  return discounts.filter(discount => (!discount.startsOn || discount.startsOn <= date) && (!discount.endsOn || discount.endsOn >= date) && students.length > 0 && students.every(student => evaluateDiscount(discount, bandDiscountFacts(student, people)) === 'eligible'))
}
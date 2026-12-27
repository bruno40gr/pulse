import { billingDate } from './academy/academy-billing'
import type { CatalogueSettings } from './catalogue-settings'
import { cents } from './contact-billing'
import { evaluateDiscount, type DiscountFacts } from './school-setup-content'

/** One subscription period, priced in cents. The school owns both eligibility and ordering. */
export function tuitionDiscounts(settings: CatalogueSettings, facts: DiscountFacts, day: string, gross: number,
  scope?: Parameters<typeof evaluateDiscount>[2]) {
  if (!billingDate(day) || !Number.isSafeInteger(gross) || gross < 0 || gross > 999999999)
    throw Error('Invalid tuition discount inputs')
  const policy = settings.discountPolicy
  const eligible = []
  for (const rule of settings.discounts) {
    if ((rule.startsOn && day < rule.startsOn) || (rule.endsOn && day > rule.endsOn)) continue
    const status = evaluateDiscount(rule, facts, scope)
    if (status === 'missing-data') return null
    if (status !== 'eligible') continue
    const amount = cents(rule.amount)
    if (!Number.isSafeInteger(amount)) return null
    const saving = (balance: number) => rule.unit === '%' ? Math.round(balance * amount / 10000) : Math.min(balance, amount)
    eligible.push({ rule, saving })
  }
  const selected = policy.combination === 'best'
    ? eligible.sort((a, b) => b.saving(gross) - a.saving(gross)).slice(0, 1)
    : eligible.sort((a, b) => a.rule.unit === b.rule.unit ? 0 :
      (a.rule.unit === '%') === (policy.order === 'percentage-first') ? -1 : 1)
  let netCents = gross
  const applied = []
  for (const { rule, saving } of selected) {
    const savedCents = saving(netCents)
    if (!savedCents) continue
    applied.push({ id: rule.id, name: rule.name, savedCents })
    netCents -= savedCents
  }
  return { policy, applied, discountCents: gross - netCents, netCents }
}

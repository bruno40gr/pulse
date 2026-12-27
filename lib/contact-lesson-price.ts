import { cents } from './contact-billing'
import { ownPriceChoices, selection, serviceHasOwnPrice, type SetupRecord } from './school-setup-content'

type Values = SetupRecord['values']
type Format = 'private' | 'group' | 'semi'

// A configured format is a complete price table. Never fill a missing length
// with a standard rate, or take the first of several conflicting entries.
function rateAt(raw: string, minutes: number, format?: Format) {
  let rows: unknown
  try { rows = JSON.parse(raw) } catch { return null }
  if (!Array.isArray(rows) || !rows.length) return null
  const seen = new Set<string>()
  let found = false
  let price: number | null = null
  for (const row of rows) {
    if (!row || !Number.isInteger(row.minutes) || row.minutes < 5 || row.minutes > 480 ||
        typeof row.price !== 'string' || !Number.isSafeInteger(cents(row.price)) ||
        (format ? !['private','semi','group'].includes(row.format) : row.format !== undefined)) return null
    const key = JSON.stringify([row.format, row.minutes])
    if (seen.has(key)) return null
    seen.add(key)
    if (row.format === format) {
      found = true
      if (row.minutes === minutes) price = cents(row.price)
    }
  }
  return found ? price : undefined
}

export function lessonPrice(service: Values, plan: Values, plans: SetupRecord[], format: Format, minutes: number) {
  if (plan.basis !== 'Per scheduled lesson' ||
      (service.ownPrice != null && !ownPriceChoices.includes(service.ownPrice))) return null
  const own = serviceHasOwnPrice(service)
  if (!own && service.formatDurationPrices !== undefined) return null
  const source = own ? service : plan
  if (source.formatDurationPrices !== undefined) {
    const rate = rateAt(source.formatDurationPrices, minutes, format)
    if (rate !== undefined) return rate
    if (format !== 'private') return null
  }
  // Legacy links describe plans available on the instrument, not which
  // format each plan covers. Don't guess between competing lesson plans.
  const links = selection(service.planIds)
  if (!own && selection(service.formats).length > 1 && plans.filter(p =>
    (!links.length || links.includes(p.id)) && p.values.kind === 'Subscription' &&
    p.values.basis === plan.basis && p.values.cadence === plan.cadence).length > 1) return null
  if (source.durationPrices) return rateAt(source.durationPrices, minutes) ?? null
  if (own || typeof plan.price !== 'string') return null
  const price = cents(plan.price)
  return Number.isSafeInteger(price) ? price : null
}

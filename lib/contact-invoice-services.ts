import { cents, type InvoiceService } from './contact-billing'
import {
  lessonFormats, lessonRatesFor, offeredPairs, selection, serviceDurations, serviceHasOwnPrice, type SetupRecord,
} from './school-setup-content'

type Values = SetupRecord['values']

// An invoice can be written without a subscription. Only quote a service's
// own rate or an explicitly linked single purchase, never a monthly plan.
function singlePlan(service: Values, plans: SetupRecord[]) {
  const ids = selection(service.planIds)
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length) return
  const linked = plans.filter(p => ids.includes(p.id))
  if (linked.length !== ids.length) return
  const singles = linked.filter(p => p.values.kind === 'Single lesson' && p.values.enabled !== 'No')
  if (singles.length === 1) return singles[0].values
}

function quote(source: Values | undefined, format: string, minutes?: number) {
  if (!source) return null
  let price = source.price
  if (source.formatDurationPrices !== undefined || source.durationPrices !== undefined) {
    if (!minutes || (!format && source.formatDurationPrices !== undefined)) return null
    const row = lessonRatesFor(source, format || 'private').find(rate => rate.minutes === minutes)
    if (!row) return null
    price = row.price
  }
  const amount = cents(price)
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null
}

export function invoiceServices(setup: Record<string, SetupRecord[]>): InvoiceService[] {
  const result: InvoiceService[] = []
  for (const service of setup.services ?? []) {
    try {
      const v = service.values
      const name = v.name?.trim()
      if (!name || v.enabled === 'No') continue
      const booking = !!v.bookingKind && v.bookingKind !== 'lesson'
      const source = serviceHasOwnPrice(v) || (booking && !v.ownPrice && (v.durationPrices || v.price))
        ? v : singlePlan(v, setup.plans ?? [])
      const pairs = offeredPairs(v)
      if (v.offeredPairs !== undefined && !pairs) continue
      const choices: {format: string; minutes?: number}[] = pairs?.length ? pairs :
        serviceDurations(v).map(minutes => ({ format: '', minutes }))
      if (!choices.length) choices.push({ format: '' })
      for (const { format, minutes } of choices) {
        const label = lessonFormats.find(f => f.id === format)?.label
        const description = [name, label, minutes && `${minutes} min`].filter(Boolean).join(' · ')
        if (description.length > 120) continue
        result.push({ id: `${service.id}:${format}:${minutes ?? ''}`, minutes, description, cents: quote(source, format, minutes) })
      }
    } catch { /* A malformed service must not prevent invoicing the others. */ }
  }
  return result
}

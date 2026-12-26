import { addBillingDays, addBillingMonths, billingDate } from '@/lib/academy/academy-billing'
import { readCatalogueSettings } from '@/lib/catalogue-settings'
import { lessonPrice } from './contact-lesson-price'
import { cents } from '@/lib/contact-billing'
import {
  defaultLevelNames, levelIds, offeredLengths, ownPriceChoices, selection,
  serviceHasOwnPrice, setupAreas, validateSetup, type SetupRecord,
} from '@/lib/school-setup-content'

type RateRequest = { service: string; plan: string; level: string; minutes: number }

/** Service assignment alone does not establish the teacher's maximum level. */
export function teachingMatch(setup: Record<string, SetupRecord[]>, person: string, target: RateRequest) {
  const teacher = unique(setup.teachers ?? [], person)
  const enabled = readCatalogueSettings(setup)?.enabledLevels
  if (!teacher || !enabled?.includes(target.level) || typeof teacher.serviceIds !== 'string' ||
    !teacher.serviceIds || typeof teacher.assignments !== 'string' || !teacher.assignments) return null
  const ids = selection(teacher.serviceIds)
  const assignments: unknown = JSON.parse(teacher.assignments)
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' ||
    !id.trim() || !unique(setup.services, id)) || !Array.isArray(assignments)) return null
  const limits = new Map<string, number>()
  for (const row of assignments) {
    if (!row || !ids.includes(row.serviceId) || limits.has(row.serviceId) || !Number.isInteger(row.maxLevel) ||
      !enabled.includes(levelIds[row.maxLevel - 1])) return null
    limits.set(row.serviceId, row.maxLevel)
  }
  if (!ids.includes(target.service)) return false
  const limit = limits.get(target.service)
  const index = levelIds.indexOf(target.level)
  return limit === undefined || index < 0 ? null : index < limit
}

function unique(rows: SetupRecord[], id: string) {
  const matches = rows.filter(row => row.id === id)
  return matches.length === 1 ? matches[0].values : undefined
}

function offered(raw: string, id: string) {
  const ids = selection(raw)
  return Array.isArray(ids) && ids.every(value => typeof value === 'string' && value.trim()) &&
    new Set(ids).size === ids.length && ids.includes(id)
}

/** Base rate only. Calendar eligibility, payment instructions and cycle totals are separate decisions. */
export function subscriptionRate(setup: Record<string, SetupRecord[]>, request: RateRequest) {
  return resolveRate(setup, request, readCatalogueSettings(setup)?.enabledLevels ?? [])
}

/** Offline recurring class proposals only. Never infer a plan from private pricing. */
export function classCatalogueRate(setup: Record<string, SetupRecord[]>, request: RateRequest, format: 'group' | 'semi') {
  return resolveRate(setup, request, readCatalogueSettings(setup)?.enabledLevels ?? [], format)
}

function resolveRate(setup: Record<string, SetupRecord[]>, request: RateRequest, enabled: string[],
  format: 'private' | 'group' | 'semi' = 'private') {
  if (setup.school?.length !== 1 || !Array.isArray(setup.services) || !Array.isArray(setup.plans)) return null
  const service = unique(setup.services, request.service)
  const plan = unique(setup.plans, request.plan)
  const services = setupAreas.find(area => area.id === 'services')
  const plans = setupAreas.find(area => area.id === 'plans')
  if (!service || !plan || !services || !plans || !enabled.includes(request.level) ||
    (service.bookingKind && service.bookingKind !== 'lesson') || !ownPriceChoices.includes(service.ownPrice) ||
    !offered(service.formats, format) || !offered(service.scheduling, 'Recurring appointments') ||
    !offered(service.levelIds, request.level) || !offered(service.planIds, request.plan) ||
    !offeredLengths(service, format).includes(request.minutes) || plan.kind !== 'Subscription' ||
    !['Fixed amount', 'Per scheduled lesson'].includes(plan.basis) || validateSetup(services, service) || validateSetup(plans, plan)) return null

  const fixed = plan.basis === 'Fixed amount'
  if (fixed && (serviceHasOwnPrice(service) || plan.durationPrices || plan.formatDurationPrices !== undefined ||
      service.formatDurationPrices !== undefined)) return null
  const amountCents = fixed ? cents(plan.price) : lessonPrice(service, plan, setup.plans, format, request.minutes)
  if (amountCents === null || !Number.isSafeInteger(amountCents)) return null
  const cadence = plan.cadence.trim()
  const unit = !fixed ? 'scheduledLesson' : cadence === 'Monthly' ? 'month' : cadence === 'Weekly' ? 'week' :
    cadence === 'Every two weeks' ? 'twoWeeks' : null
  if (!unit) return null
  return { amountCents, unit, cadence, basis: plan.basis, firstPeriod: plan.first.trim() }
}

/** Hypothetical tuition only. Dates and lesson counts are scenario inputs, never invoice evidence. */
export function estimateTuition(rate: NonNullable<ReturnType<typeof subscriptionRate>>, scenario: {
  cycleStart: string; serviceStart: string; anchor?: string; totalLessons?: number; remainingLessons?: number
}) {
  const { cycleStart, serviceStart, totalLessons, remainingLessons } = scenario
  if (![cycleStart, serviceStart].every(day => /^20\d{2}-/.test(day) && billingDate(day))) return null
  // A short month can clip the anchor day. Advance from the original date.
  const anchor = scenario.anchor ?? cycleStart
  if (!billingDate(anchor) || anchor > cycleStart) return null
  const months = (Number(cycleStart.slice(0, 4)) - Number(anchor.slice(0, 4))) * 12 +
    Number(cycleStart.slice(5, 7)) - Number(anchor.slice(5, 7))
  if (rate.cadence === 'Monthly' && addBillingMonths(anchor, months) !== cycleStart) return null
  const end = rate.cadence === 'Monthly' ? addBillingMonths(anchor, months + 1) :
    rate.cadence === 'Weekly' ? addBillingDays(cycleStart, 7) :
    rate.cadence === 'Every two weeks' ? addBillingDays(cycleStart, 14) : null
  if (!end || serviceStart < cycleStart || serviceStart >= end) return null
  const partial = serviceStart > cycleStart
  const rule = partial ? rate.firstPeriod : 'Full amount'
  const perLesson = rate.unit === 'scheduledLesson'
  let tuitionCents = rate.amountCents
  if (perLesson || rule === 'Prorate by scheduled lessons') {
    if (totalLessons === undefined || !Number.isSafeInteger(totalLessons) || totalLessons < 0) return null
    const remaining = remainingLessons ?? (partial ? undefined : totalLessons)
    if (remaining !== undefined && (!Number.isSafeInteger(remaining) || remaining < 0 || remaining > totalLessons ||
      (!partial && remaining !== totalLessons))) return null
    if (perLesson) {
      const count = rule === 'Full amount' ? totalLessons : rule === 'Remaining scheduled lessons' ? remaining : undefined
      if (count === undefined) return null
      tuitionCents *= count
    } else {
      if (!totalLessons || remaining === undefined || !Number.isSafeInteger(tuitionCents * remaining)) return null
      tuitionCents = Math.round(tuitionCents * remaining / totalLessons)
    }
  } else {
    if (totalLessons !== undefined || remainingLessons !== undefined) return null
    if (rule === 'Prorate by calendar days') {
      const days = (start: string) => (Date.parse(end) - Date.parse(start)) / 86400000
      tuitionCents = Math.round(tuitionCents * days(serviceStart) / days(cycleStart))
    } else if (rule !== 'Full amount') return null
  }
  if (!Number.isSafeInteger(tuitionCents) || tuitionCents < 0 || tuitionCents > 999999999) return null
  return { cycleStart, cycleEndExclusive: end, serviceStart, tuitionCents }
}

/** Catalogue prices only. The selector cannot distinguish two plans with the same class label. */
export function monthlyOffers(setup: Record<string, SetupRecord[]>) {
  const enabled = readCatalogueSettings(setup)?.enabledLevels
  if (!enabled || setup.school.length !== 1 || !Array.isArray(setup.services) || !Array.isArray(setup.plans)) return null
  const offers = new Map<string, (RateRequest & { title: string; levelName: string; priceCents: number;
    cadence: string; basis: string; firstPeriod: string }) | null>()
  for (const { id: service, values } of setup.services) {
    const title = values.name?.trim()
    if (!title || !service || service !== service.trim() || service.length > 128) continue
    const ids = selection(values.planIds)
    if (!Array.isArray(ids)) continue
    const monthly = ids.filter(id => typeof id === 'string' && id && id === id.trim() && id.length <= 128 &&
      ['Fixed amount', 'Per scheduled lesson'].includes(unique(setup.plans, id)?.basis ?? '') &&
      unique(setup.plans, id)?.cadence === 'Monthly')
    for (const level of enabled) {
      if (!offered(values.levelIds, level)) continue
      const levelName = setup.school[0].values[level]?.trim() || defaultLevelNames[level]
      for (const minutes of offeredLengths(values, 'private')) {
        for (const plan of monthly) {
          const selection = { service, plan, level, minutes }
          const rate = resolveRate(setup, selection, enabled)
          if (!rate || rate.cadence !== 'Monthly' ||
            (rate.basis === 'Fixed amount' ? rate.unit !== 'month' : rate.unit !== 'scheduledLesson')) continue
          const key = `${title} · ${levelName} · ${minutes} min`.toLowerCase()
          offers.set(key, offers.has(key) ? null : { ...selection, title, levelName, priceCents: rate.amountCents,
            cadence: rate.cadence, basis: rate.basis, firstPeriod: rate.firstPeriod })
        }
      }
    }
  }
  return [...offers.values()].filter(item => item !== null)
}
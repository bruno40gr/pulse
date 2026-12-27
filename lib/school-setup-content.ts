import { orderPrice } from './academy/service-order'
/** Fictional records, not live configuration. */
import { validateSchedulingPolicy } from '@/lib/scheduling-policy'
export type TeacherAvailability = { id: string; day: number; from: number; to: number }
export type TeacherDateOverride = { date: string; blocks: TeacherAvailability[] }
export type TeacherWeekSchedule = { week: string; blocks: TeacherAvailability[] }
export function teacherWeekAvailability(base: TeacherAvailability[], weeks: TeacherWeekSchedule[], date: string) {
  return [...weeks].filter(item => item.week <= date).sort((a, b) => b.week.localeCompare(a.week))[0]?.blocks ?? base
}
export type TeacherTimeOff = { id: string; name?: string; sickLeave?: boolean; start: string; end: string; allDay: boolean; from: number; to: number }
export function teacherDayIndex(date: string) { return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7 }
export function teacherAvailabilityForDate(base: TeacherAvailability[], overrides: TeacherDateOverride[], timeOff: TeacherTimeOff[], date: string) {
  let blocks = (overrides.find(item => item.date === date)?.blocks ?? base.filter(item => item.day === teacherDayIndex(date))).map(block => ({ ...block }))
  for (const off of timeOff.filter(item => item.start <= date && item.end >= date)) {
    const from = off.allDay ? 360 : off.from, to = off.allDay ? 1320 : off.to
    blocks = blocks.flatMap(block => {
      if (block.to <= from || block.from >= to) return [block]
      return [...(block.from < from ? [{ ...block, to: from }] : []), ...(block.to > to ? [{ ...block, id: `${block.id}:after:${off.id}`, from: to }] : [])]
    })
  }
  return blocks
}
export function validateTeacherExceptions(values: Record<string, string>): string | null {
  const schedulingError = validateSchedulingPolicy(values)
  if (schedulingError) return schedulingError
  const validDate = (value: string) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
  const validTimes = (block: TeacherAvailability) => block && Number.isInteger(block.from) && Number.isInteger(block.to) && block.from >= 360 && block.to <= 1320 && block.from < block.to
  try {
    const weeks: TeacherWeekSchedule[] = JSON.parse(values.availabilityWeeks || '[]')
    if (!Array.isArray(weeks) || weeks.some(item => !item || !validDate(item.week) || teacherDayIndex(item.week) !== 0 || !Array.isArray(item.blocks) || item.blocks.some(block => !validTimes(block) || !Number.isInteger(block.day) || block.day < 0 || block.day > 6) || item.blocks.some((block, i) => item.blocks.some((other, j) => i !== j && block.day === other.day && block.from < other.to && other.from < block.to))) || new Set(weeks.map(item => item.week)).size !== weeks.length) return 'Check weekly availability and overlapping times.'
    const overrides: TeacherDateOverride[] = JSON.parse(values.availabilityOverrides || '[]')
    if (!Array.isArray(overrides) || overrides.some(item => !item || !validDate(item.date) || !Array.isArray(item.blocks) || item.blocks.some(block => !validTimes(block)) || item.blocks.some((block, index) => item.blocks.some((other, j) => index !== j && block.from < other.to && other.from < block.to))) || new Set(overrides.map(item => item.date)).size !== overrides.length) return 'Check date-specific availability and overlapping times.'
    const timeOff: TeacherTimeOff[] = JSON.parse(values.timeOff || '[]')
    if (!Array.isArray(timeOff) || timeOff.some(item => !item || !item.id || (item.sickLeave !== undefined && typeof item.sickLeave !== 'boolean') || !validDate(item.start) || !validDate(item.end) || item.end < item.start || typeof item.allDay !== 'boolean' || (!item.allDay && !validTimes(item as unknown as TeacherAvailability)))) return 'Check time-off dates, hours and sick-leave selection.'
  } catch { return 'Check date-specific availability and time off.' }
  if (values.mealBreakMinutes && !['30', '45', '60'].includes(values.mealBreakMinutes)) return 'Choose a meal break of at least 30 minutes.'
  return null
}
export type SetupRoom = { conferenceUrl?: string; id: string; name: string; capacity: string; serviceIds: string[]; allServices?: boolean }
export type SetupMaterial = { id: string; name: string; cost: string; fileName?: string; fileUrl?: string; sourceUrl?: string; publisher?: string }
export type SetupCurriculum = Record<string, string[]>
export type SetupRecord = { id: string; values: Record<string, string>; rooms?: SetupRoom[]; curriculum?: SetupCurriculum }
export type SetupField = { key: string; label: string; options?: string[]; type?: 'email' | 'number' | 'time' | 'date'; optional?: boolean }
export type SetupArea = { id: string; title: string; singular: string; fields: SetupField[]; defaults: Record<string, string>; records: SetupRecord[]; singleton?: boolean }
const f = (key: string, label: string, options?: string[]): SetupField => ({ key, label, options })
/** One opening window per weekday; a day absent from the list is closed. */
export type AcademyDay = { day: number; open: string; close: string }
export const academyDayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const academyHoursDefaults = JSON.stringify([0, 1, 2, 3, 4].map(day => ({ day, open: '12:00', close: '21:00' })).concat([{ day: 5, open: '09:00', close: '15:00' }]))
const validClock = (value: unknown): value is string => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
/** Times are school-local. A close earlier than its open ends the next morning, so an overnight
 * location needs no second record and no migration later — `endsNextDay` just names it. */
export function parseAcademyHours(value?: string): { day: number; open: string; close: string; closed: boolean; endsNextDay: boolean }[] {
  let parsed: unknown = []
  try { parsed = JSON.parse(value || '[]') } catch { parsed = [] }
  const days = Array.isArray(parsed) ? parsed.filter((item): item is AcademyDay => Boolean(item) && Number.isInteger((item as AcademyDay).day) && (item as AcademyDay).day >= 0 && (item as AcademyDay).day <= 6 && validClock((item as AcademyDay).open) && validClock((item as AcademyDay).close)) : []
  if (!days.length) return parseAcademyHours(academyHoursDefaults)
  return academyDayNames.map((_, day) => {
    const match = days.find(item => item.day === day)
    return match ? { day, open: match.open, close: match.close, closed: false, endsNextDay: match.close <= match.open } : { day, open: '', close: '', closed: true, endsNextDay: false }
  })
}
export function academyHoursError(value?: string): string | null {
  if (!value) return null
  let parsed: unknown
  try { parsed = JSON.parse(value) } catch { return 'Check the academy hours.' }
  if (!Array.isArray(parsed) || parsed.length > 7) return 'Check the academy hours.'
  for (const item of parsed) {
    const day = item as AcademyDay
    if (!day || !Number.isInteger(day.day) || day.day < 0 || day.day > 6 || new Set((parsed as AcademyDay[]).map(entry => entry?.day)).size !== parsed.length) return 'Check the academy hours.'
    if (!validClock(day.open) || !validClock(day.close) || day.open === day.close) return `Check the hours for ${academyDayNames[day.day]}.`
  }
  return null
}
export function formatAcademyHours(value?: string): string {
  if (!value) return ''
  const days = parseAcademyHours(value)
  const groups: { from: number; to: number; text: string }[] = []
  for (const entry of days) {
    const text = entry.closed ? 'closed' : `${entry.open}–${entry.close}${entry.endsNextDay ? ' (+1 day)' : ''}`
    const last = groups[groups.length - 1]
    if (last && last.text === text) last.to = entry.day
    else groups.push({ from: entry.day, to: entry.day, text })
  }
  return groups.map(group => `${group.from === group.to ? academyDayNames[group.from].slice(0, 3) : `${academyDayNames[group.from].slice(0, 3)}–${academyDayNames[group.to].slice(0, 3)}`} ${group.text}`).join(' · ')
}
export const setupAreas: SetupArea[] = [
  { id: 'school', title: 'School details', singular: 'school details', singleton: true, fields: [f('name', 'School name'), { key: 'email', label: 'Contact email', type: 'email' }, f('phone', 'Phone'), { key: 'lessonLengths', label: 'Lesson lengths (minutes, comma-separated)', optional: true }, f('timezone', 'Timezone', ['America/Los_Angeles', 'America/New_York', 'Europe/London']), { key: 'ein', label: 'EIN / tax number', optional: true }, { key: 'salesTaxId', label: 'Sales tax ID', optional: true }], defaults: { name: '', email: '', phone: '', lessonLengths: '30, 45, 60', timezone: 'America/Los_Angeles', ein: '', salesTaxId: '', logo: '' }, records: [{ id: 'school', values: { name: 'Headliner Music', email: 'hello@example.test', phone: '202-555-0100', timezone: 'America/Los_Angeles', level1: 'Level 1', level2: 'Level 2', level3: 'Level 3' } }] },
  { id: 'locations', title: 'Locations & rooms', singular: 'location', fields: [f('name', 'Location name'), f('address', 'Street address'), { key: 'city', label: 'City', optional: true }, { key: 'state', label: 'State / region', optional: true }, { key: 'postal', label: 'Postal code', optional: true }, { key: 'phone', label: 'Location phone', optional: true }, { key: 'email', label: 'Location email', type: 'email', optional: true }, { key: 'hours', label: 'Academy hours', optional: true }], defaults: { name: '', address: '', city: '', state: '', postal: '', hours: academyHoursDefaults }, records: [{ id: 'studio', values: { name: 'Headliner Rocklin', address: 'Sample studio address', city: 'Rocklin', state: 'CA', postal: '' }, rooms: [{ id: 'piano-room', name: 'Piano room', capacity: '1', serviceIds: ['piano'] }, { id: 'ensemble-room', name: 'Ensemble room', capacity: '8', serviceIds: ['piano', 'tiny'] }] }] },
  { id: 'plans', title: 'Plans & prices', singular: 'plan', fields: [f('kind', 'Purchase option', ['Subscription', 'Single lesson', 'Lesson pack', 'Prepaid term']), f('basis', 'Price calculation', ['Per scheduled lesson', 'Fixed amount']), { key: 'price', label: 'Price (USD)', type: 'number' }, f('cadence', 'Bill', ['Monthly', 'Weekly', 'Every two weeks']), f('first', 'First billing period', ['Remaining scheduled lessons', 'Full amount', 'Prorate by calendar days', 'Prorate by scheduled lessons']), { key: 'visits', label: 'Included lessons', type: 'number' }, { key: 'fee', label: 'Sign-up fee (USD)', type: 'number' }, { key: 'deposit', label: 'Deposit (USD)', type: 'number' }], defaults: { kind: 'Subscription', basis: 'Per scheduled lesson', price: '50', cadence: 'Monthly', first: 'Remaining scheduled lessons', visits: '10', fee: '0', deposit: '0' }, records: [{ id: 'monthly', values: { name: 'Monthly per lesson', kind: 'Subscription', basis: 'Per scheduled lesson', price: '50', cadence: 'Monthly', first: 'Remaining scheduled lessons', visits: '10', fee: '0', deposit: '0' } }, { id: 'flat', values: { name: 'Monthly fixed amount', kind: 'Subscription', basis: 'Fixed amount', price: '160', cadence: 'Monthly', first: 'Full amount', visits: '10', fee: '0', deposit: '0' } }] },
  { id: 'services', title: 'Services & programs', singular: 'service', fields: [f('name', 'Service name'), f('durations', 'Lesson lengths (minutes, comma-separated)'), { key: 'minAge', label: 'Minimum age', type: 'number', optional: true }, { key: 'maxAge', label: 'Maximum age', type: 'number', optional: true }], defaults: { name: '', durations: '30, 45, 60', minAge: '', maxAge: '' }, records: [{ id: 'piano', values: { name: 'Piano', durations: '30, 60', formats: '["private"]', levelIds: '["level1","level2","level3"]', scheduling: '["Recurring appointments"]', minAge: '', maxAge: '' } }, { id: 'tiny', values: { name: 'Tiny Keys', durations: '45', formats: '["group"]', levelIds: '["level1","level2","level3"]', scheduling: '["Scheduled class series"]', minAge: '4', maxAge: '7' } }] },
  // Prepackaged so an owner can use the catalogue as-is and only rename what differs.
  { id: 'groupTypes', title: 'Group types', singular: 'group type', fields: [f('name', 'Name'), { key: 'description', label: 'What it is' }, f('enabled', 'Available', ['Yes', 'No'])], defaults: { name: '', description: '', enabled: 'Yes' }, records: [
    { id: 'band', values: { name: 'Band', description: 'Enrolled students rehearse together on a recurring schedule toward a shared repertoire.', enabled: 'Yes' } },
    { id: 'ensemble', values: { name: 'Ensemble', description: 'A larger mixed-instrument group rehearsing together on a recurring schedule.', enabled: 'Yes' } },
    { id: 'practice-team', values: { name: 'Practice team', description: 'Students who train together around shared techniques on a recurring schedule.', enabled: 'Yes' } },
  ] },
  { id: 'eventTypes', title: 'Event types', singular: 'event type', fields: [f('name', 'Name'), { key: 'description', label: 'What it is' }, f('enabled', 'Available', ['Yes', 'No']), { ...f('autoPromoteWaitlist', 'Automatically fill open seats from the waitlist', ['Yes', 'No']), optional: true }, f('requiresStaff', 'Requires staff?', ['Yes', 'No']), { key: 'minimumStaff', label: 'Minimum staff', type: 'number' }], defaults: { name: '', description: '', enabled: 'Yes', autoPromoteWaitlist: 'Yes', requiresStaff: 'No', minimumStaff: '1' }, records: [
    { id: 'performance', values: { name: 'Performance', description: 'A recital or showcase where students present what they prepared.', enabled: 'Yes' } },
    { id: 'camp', values: { name: 'Camp', description: 'A themed program with a start and end date, often during school breaks.', enabled: 'Yes' } },
    { id: 'workshop', values: { name: 'Workshop', description: 'A short event focused on one skill, without ongoing membership.', enabled: 'Yes' } },
    { id: 'birthday', values: { name: 'Birthday party', description: 'A private celebration booking, priced by the hour.', enabled: 'Yes' } },
    { id: 'karaoke', values: { name: 'Karaoke night', description: 'A private singing event, priced by the hour.', enabled: 'Yes' } },
    { id: 'private', values: { name: 'Private event', description: 'Any other private booking of the space, priced by the hour.', enabled: 'Yes' } },
  ] },
  { id: 'teachers', title: 'Teachers', singular: 'teacher', fields: [f('name', 'Teacher name'), f('service', 'Service'),  f('location', 'Location'), f('days', 'Working days (comma-separated)'), { key: 'from', label: 'Start time', type: 'time' }, { key: 'to', label: 'End time', type: 'time' }], defaults: { name: '', service: 'piano', levels: 'Beginner, Intermediate', location: 'studio', days: 'Monday, Tuesday', from: '14:00', to: '18:00' }, records: [{ id: 'jordan', values: { name: 'Jordan Vale', service: 'piano', levels: 'Beginner, Intermediate, Advanced', location: 'studio', days: 'Monday, Tuesday, Wednesday, Thursday', from: '14:00', to: '18:00' } }] },
  { id: 'policies', title: 'Policies', singular: 'school policies', singleton: true, fields: [f('name', 'Policy name'), { key: 'notice', label: 'Cancellation notice (hours)', type: 'number' }, f('timely', 'With sufficient notice', ['Issue a makeup', 'No makeup']), f('late', 'Late cancellations', ['No makeup', 'Issue a makeup']), { key: 'expiry', label: 'Makeup expiry (months; 0 means no expiry)', type: 'number' }, { key: 'closure', label: 'Closure name', optional: true }, { key: 'start', label: 'Closed from', type: 'date', optional: true }, { key: 'end', label: 'Closed through', type: 'date', optional: true }], defaults: { name: 'School defaults', notice: '24', timely: 'Issue a makeup', late: 'No makeup', expiry: '6', closure: '', start: '', end: '' }, records: [{ id: 'policy', values: { name: 'School defaults', notice: '24', timely: 'Issue a makeup', late: 'No makeup', expiry: '6', closure: 'Winter break', start: '2026-12-24', end: '2027-01-01' } }] },
]
export type SetupExperience = 'new' | 'configured'
export const levelIds = ['level1', 'level2', 'level3', 'level4', 'level5']
export const defaultLevelNames: Record<string, string> = { level1: 'Level 1', level2: 'Level 2', level3: 'Level 3', level4: 'Level 4', level5: 'Level 5' }
/** Catalogue metadata checked against Hal Leonard on November 9, 2026.
 * Preview records only: retail USD prices, no licensed files or live catalogue sync.
 */
export function createMaterials(experience: SetupExperience): SetupMaterial[] {
  if (experience === 'new') return []
  const publisher = 'Hal Leonard Student Piano Library'
  return [
    { id: 'hl-296001', name: 'Piano Lessons – Book 1', cost: '8.99', publisher, sourceUrl: 'https://www.halleonard.com/product/296001/piano-lessons-book-1' },
    { id: 'hl-296006', name: 'Piano Lessons Book 2', cost: '8.99', publisher, sourceUrl: 'https://www.halleonard.com/product/296006/piano-lessons-book-2' },
    { id: 'hl-296011', name: 'Piano Lessons Book 3 – Revised Edition', cost: '9.99', publisher, sourceUrl: 'https://www.halleonard.com/feature/12130005/level-3' },
    { id: 'hl-296002', name: 'Piano Practice Games Book 1 (with Online Audio)', cost: '10.99', publisher, sourceUrl: 'https://www.halleonard.com/product/296002/piano-practice-games-book-1-with-online-audio' },
    { id: 'hl-296007', name: 'Piano Practice Games Book 2', cost: '10.99', publisher, sourceUrl: 'https://www.halleonard.com/feature/12130004/level-2' },
    { id: 'hl-296106', name: 'Piano Technique Book 2', cost: '8.99', publisher, sourceUrl: 'https://www.halleonard.com/feature/12130004/level-2' },
    { id: 'hl-296008', name: 'Piano Solos Book 2', cost: '8.99', publisher, sourceUrl: 'https://www.halleonard.com/feature/12130004/level-2' },
    { id: 'hl-296024', name: 'Piano Theory Workbook – Book 2', cost: '8.99', publisher, sourceUrl: 'https://www.halleonard.com/feature/12130004/level-2' },
    { id: 'hl-296025', name: 'Piano Theory Workbook – Book 3 – Revised Edition', cost: '8.99', publisher, sourceUrl: 'https://www.halleonard.com/feature/12130005/level-3' },
  ]
}
export function cloneCurriculum(curriculum: SetupCurriculum = {}): SetupCurriculum {
  return Object.fromEntries(Object.entries(curriculum).map(([id, materials]) => [id, [...materials]]))
}
export function validateMaterial(material: Pick<SetupMaterial, 'name' | 'cost'>): string | null {
  if (!material.name.trim()) return 'Enter a material name.'
  if (!/^\d+(\.\d{1,2})?$/.test(material.cost)) return 'Enter a non-negative cost with up to two decimal places.'
  return null
}
export const lessonFormats = [{ id: 'private', label: 'Private' }, { id: 'semi', label: 'Semi-private' }, { id: 'group', label: 'Group' }]
export const schedulingChoices = [
  { value: 'Recurring appointments', label: 'Ongoing weekly lessons', description: 'A repeating time slot for each student, continuing until stopped.' },
  { value: 'Scheduled class series', label: 'Fixed-date courses', description: 'Students enroll in a set of class dates with a defined start and end.' },
  { value: 'Single appointments', label: 'One-off lessons', description: 'A single lesson booked independently, with no repeating schedule.' },
]
export const schedulingOptions = schedulingChoices.map(option => option.value)
export function selection(value?: string): string[] { return value ? JSON.parse(value) : [] }
export function serviceDefaults(source?: SetupRecord): Record<string, string> {
  if (source?.values.bookingKind === 'order') source = undefined
  return { durations: '30, 45, 60', formats: '["private"]', levelIds: JSON.stringify(levelIds.slice(0, 3)), scheduling: '["Recurring appointments"]', ownPrice: "Uses the school's pricing", minAge: '', maxAge: '', ...source?.values, name: '', image: '', planIds: '[]' }
}
export function createSetupData(experience: SetupExperience = 'configured'): Record<string, SetupRecord[]> {
  return Object.fromEntries(setupAreas.map(area => [area.id, experience === 'new' ? [] : area.records.map((record): SetupRecord => ({
    id: record.id,
    values: area.id === 'school' ? { ...defaultLevelNames, ...record.values } : area.id === 'services' ? { ...serviceDefaults(), ...record.values, planIds: JSON.stringify(record.id === 'piano' ? ['monthly'] : ['flat']) } : area.id === 'teachers' ? { ...record.values, levelIds: JSON.stringify(levelIds) } : area.id === 'plans' ? normalizePricing(record.values) : { ...record.values },
    ...(record.rooms ? { rooms: record.rooms.map(room => ({ ...room, serviceIds: [...room.serviceIds] })) } : {}),
    ...(area.id === 'services' ? { curriculum: record.id === 'piano' ? { level1: ['hl-296001'], level2: ['hl-296006'], level3: ['hl-296011'] } : {} } : {}),
  }))]))
}
/** $40, or $40.50. No currency code and no trailing zeros: the labels around it already say USD. */
const plainAmount = (value: string | undefined) => {
  const amount = Number(value) || 0
  return `$${Number.isInteger(amount) ? String(amount) : amount.toFixed(2)}`
}
const BILLED: Record<string, string> = { Monthly: 'monthly', Weekly: 'weekly', 'Every two weeks': 'every two weeks' }
const PER: Record<string, string> = { Monthly: 'per month', Weekly: 'per week', 'Every two weeks': 'every two weeks' }
/** A sign-up fee or a deposit changes what a family pays, so a name states it when it exists. */
function extrasLabel(values: Record<string, string>): string[] {
  return [Number(values.fee) > 0 ? `plus ${plainAmount(values.fee)} sign-up fee` : '', Number(values.deposit) > 0 ? `plus ${plainAmount(values.deposit)} deposit` : ''].filter(Boolean)
}
/** How a plan reads on a screen: the price first, then what it buys. No plumbing words. */
export function pricingName(values: Record<string, string>): string {
  if (values.formatDurationPrices !== undefined && values.basis === 'Per scheduled lesson') {
    const prices = lessonFormats.map(({ id, label }) => {
      const rows = lessonRatesFor(values, id)
      return rows.length ? `${label}: ${rows.map(row => `${row.minutes} min ${plainAmount(row.price)}`).join(' / ')}` : ''
    }).filter(Boolean)
    return [...prices, BILLED[values.cadence] || 'monthly', ...extrasLabel(values)].join(' · ')
  }
  const rates = durationRates(values)
  const label = values.kind === 'Single lesson'
    ? `${plainAmount(values.price)} per lesson`
    : ['Lesson pack', 'Prepaid term'].includes(values.kind)
      ? `${plainAmount(values.price)} for ${values.visits || '10'} lessons`
      : rates.length
        ? `${rates.map(rate => rate.price ? plainAmount(rate.price) : 'No price').join(' / ')} per lesson, billed ${BILLED[values.cadence] || 'monthly'}`
        : `${plainAmount(values.price)} ${values.basis === 'Per scheduled lesson' ? 'per lesson' : PER[values.cadence] || 'per month'}`
  return [label, ...extrasLabel(values)].join(', ')
}
export type DurationRate = { minutes: number; price: string }
export function durationRates(values: Record<string, string>): DurationRate[] {
  if (values.kind !== 'Subscription' || values.basis !== 'Per scheduled lesson') return []
  try {
    const parsed: unknown = JSON.parse(values.durationPrices || '[]')
    return Array.isArray(parsed) ? parsed.filter((item): item is DurationRate => !!item && typeof item === 'object' && Number.isInteger(item.minutes) && typeof item.price === 'string') : []
  } catch { return [] }
}
/**
 * A service uses the plan's price unless it says otherwise. The owner's words are "has its own
 * price" - the product never says override, exception or fallback, because those are our words.
 */
export const ownPriceChoices = ["Uses the school's pricing", 'Has its own price']
export function serviceHasOwnPrice(values: Record<string, string>): boolean {
  return values.ownPrice === 'Has its own price'
}
export function serviceDurations(values: Record<string, string>): number[] {
  return [...new Set((values.durations || '').split(',').map(value => Number(value.trim())).filter(minutes => Number.isInteger(minutes) && minutes >= 5 && minutes <= 480))].sort((a, b) => a - b)
}
/** Only an explicit allow-list narrows the independent axes. Never infer it from prices. */
function readPairs(values: Record<string, string>, draft: boolean) {
  try {
    const formats = selection(values.formats)
    const lengths = serviceDurations(values)
    if (!Array.isArray(formats) || !formats.length || new Set(formats).size !== formats.length ||
      formats.some(id => !lessonFormats.some(item => item.id === id)) ||
      (values.defaultFormat !== undefined && !formats.includes(values.defaultFormat))) return null
    if (values.offeredPairs === undefined) return formats.flatMap(format => lengths.map(minutes => ({ format, minutes })))
    const rows: { format: string; minutes: number }[] = JSON.parse(values.offeredPairs)
    if (!Array.isArray(rows) || rows.some(row => !row || !formats.includes(row.format) || !lengths.includes(row.minutes)) ||
      new Set(rows.map(row => `${row.format}:${row.minutes}`)).size !== rows.length) return null
    if (!draft && (!rows.length || formats.some(id => !rows.some(row => row.format === id)) || lengths.some(n => !rows.some(row => row.minutes === n)))) return null
    return rows
  } catch { return null }
}

export const offeredPairs = (values: Record<string, string>) => readPairs(values, false)
// While editing, a row or column may temporarily have no selected combinations.
export const draftPairs = (values: Record<string, string>) => readPairs(values, true)

export function offeredLengths(values: Record<string, string>, format: string) {
  return (offeredPairs(values) ?? []).filter(row => row.format === format).map(row => row.minutes)
}

/** A service stores its own prices in the same shape a plan uses, read without a plan's kind gate. */
export function serviceDurationRates(values: Record<string, string>): DurationRate[] {
  try {
    const parsed: unknown = JSON.parse(values.durationPrices || '[]')
    return Array.isArray(parsed) ? parsed.filter((item): item is DurationRate => !!item && typeof item === 'object' && Number.isInteger(item.minutes) && typeof item.price === 'string') : []
  } catch { return [] }
}
type PriceValues = Record<string, string>
type FormatRate = DurationRate & { format: string }

// Keep incomplete input editable, but never quote from an invalid or ambiguous table.
function priceRows(raw: string, formatted: true, draft?: boolean): FormatRate[] | null
function priceRows(raw: string, formatted: false, draft?: boolean): DurationRate[] | null
function priceRows(raw: string, formatted: boolean, draft = false): DurationRate[] | null {
  try {
    const rows = JSON.parse(raw)
    if (!Array.isArray(rows) || !rows.length) return null
    const seen = new Set<string>()
    for (const row of rows) {
      if (!row || !Number.isInteger(row.minutes) || row.minutes < 5 || row.minutes > 480 ||
        typeof row.price !== 'string' || (!draft && !/^\d{1,7}(\.\d{1,2})?$/.test(row.price)) ||
        (formatted ? !lessonFormats.some(item => item.id === row.format) : row.format !== undefined)) return null
      const key = `${row.format}:${row.minutes}`
      if (seen.has(key)) return null
      seen.add(key)
    }
    return rows
  } catch { return null }
}

export function formatRows(values: PriceValues, draft = false) {
  return priceRows(values.formatDurationPrices, true, draft) ?? []
}

export function lessonRatesFor(values: PriceValues, format: string): DurationRate[] {
  if (!lessonFormats.some(item => item.id === format)) return []
  if (values.offeredPairs !== undefined) {
    const lengths = offeredLengths(values, format)
    return formatRows(values).filter(row => row.format === format && lengths.includes(row.minutes))
  }
  if (values.formatDurationPrices !== undefined) {
    const rows = formatRows(values)
    const matching = rows.filter(row => row.format === format)
    if (!rows.length || matching.length || format !== 'private') return matching
  }
  return priceRows(values.durationPrices, false) ?? []
}

export function editFormatPrices(values: PriceValues, format: string, rates: string) {
  const existing = formatRows(values, true)
  if (values.formatDurationPrices !== undefined && !existing.length) return values
  const rows = existing.filter(row => row.format !== format)
  for (const { minutes, price } of JSON.parse(rates)) rows.push({ format, minutes, price })
  const next = { ...values }
  if (rows.length) next.formatDurationPrices = JSON.stringify(rows)
  else delete next.formatDurationPrices
  return next
}

/** Removing the final row switches Billing back to legacy pricing. Never do that
 * implicitly for an offered format when editing an existing table. */
export function removedPriceError(previous: PriceValues | undefined, next: PriceValues, isService: boolean) {
  if (!previous || (isService && !serviceHasOwnPrice(next))) return null
  const offered = isService ? selection(next.formats) : lessonFormats.map(item => item.id)
  const before = formatRows(previous)
  const after = formatRows(next, true)
  for (const { id, label } of lessonFormats) {
    if (offered.includes(id) && before.some(row => row.format === id) && !after.some(row => row.format === id)) {
      return `Set a ${label.toLowerCase()} price.`
    }
  }
  if (previous.durationPrices && !next.durationPrices && next.basis === 'Per scheduled lesson' && !after.some(row => row.format === 'private')) return 'Set a standard price.'
  return null
}

export function servicePricePrefill(values: PriceValues, plans: SetupRecord[], format = 'private'): DurationRate[] {
  const chosen = plans.filter(plan => selection(values.planIds).includes(plan.id))
  const scheduled = chosen.filter(({ values: plan }) => plan.kind === 'Subscription' && plan.basis === 'Per scheduled lesson')
  const sources = scheduled.length ? scheduled : chosen
  return (values.offeredPairs === undefined ? serviceDurations(values) : offeredLengths(values, format)).map(minutes => {
    const prices = new Set(sources.map(({ values: plan }) => plan.durationPrices || plan.formatDurationPrices !== undefined
      ? lessonRatesFor(plan, format).find(item => item.minutes === minutes)?.price : plan.price))
    const [price] = prices
    return { minutes, price: prices.size === 1 && price ? price : '' }
  })
}

export function servicePriceDraft(values: PriceValues, plans: SetupRecord[]) {
  if (values.durationPrices || values.formatDurationPrices !== undefined) return values
  const formats = selection(values.formats)
  if (values.offeredPairs !== undefined) {
    const rows = formats.flatMap(format => servicePricePrefill(values, plans, format).map(rate => ({ ...rate, format })))
    return { ...values, formatDurationPrices: JSON.stringify(rows) }
  }
  const standard = servicePricePrefill(values, plans, formats.includes('private') ? 'private' : formats[0])
  let next: PriceValues = { ...values, durationPrices: JSON.stringify(standard) }
  if (formats.length > 1) for (const format of formats.filter(id => id !== 'private')) {
    const rates = servicePricePrefill(values, plans, format)
    next = editFormatPrices(next, format, JSON.stringify(rates))
  }
  return next
}

/** Keep unchecked rates in the editor until save, so undo and failed saves are lossless. */
export function changeOffering(values: PriceValues, format: string, minutes: number, checked: boolean): PriceValues {
  const pairs = draftPairs(values)
  if (!pairs || !selection(values.formats).includes(format) || !serviceDurations(values).includes(minutes)) return values
  const next = pairs.filter(row => row.format !== format || row.minutes !== minutes)
  if (checked) next.push({ format, minutes })
  const result: PriceValues = { ...values, offeredPairs: JSON.stringify(next) }
  if (values.offeredPairs === undefined && (values.durationPrices || values.formatDurationPrices !== undefined)) {
    const explicit = formatRows(values, true)
    if (values.formatDurationPrices !== undefined && !explicit.length) return values
    const standard = values.durationPrices ? priceRows(values.durationPrices, false, true) : []
    if (!standard) return values
    const rows = [...explicit]
    for (const id of selection(values.formats)) {
      if (explicit.length && (id !== 'private' || explicit.some(row => row.format === id))) continue
      for (const rate of standard) rows.push({ ...rate, format: id })
    }
    if (rows.length) result.formatDurationPrices = JSON.stringify(rows)
    delete result.durationPrices
  }
  return result
}

export function changeServiceAxis(values: PriceValues, key: 'durations' | 'formats', value: string): PriceValues {
  const next = { ...values, [key]: value }
  const formats = selection(next.formats)
  if (next.defaultFormat && !formats.includes(next.defaultFormat)) delete next.defaultFormat
  if (values.offeredPairs === undefined) return next
  const previous = draftPairs(values)
  if (!previous) return next
  const lengths = serviceDurations(next)
  const pairs = formats.flatMap(format => lengths.map(minutes => ({ format, minutes })))
  next.offeredPairs = JSON.stringify(pairs.filter(pair => !selection(values.formats).includes(pair.format) ||
    !serviceDurations(values).includes(pair.minutes) || previous.some(row => row.format === pair.format && row.minutes === pair.minutes)))
  return next
}

export function savedServicePricing(values: PriceValues): PriceValues {
  if (values.bookingKind === 'order') return {
    name: values.name, image: values.image || '', bookingKind: 'order', enabled: values.enabled || 'Yes',
    orderRate: values.orderRate || '', orderBasis: values.orderBasis, invoiceTiming: values.invoiceTiming,
    durations: '', planIds: '[]', formats: '[]', levelIds: '[]', scheduling: '[]',
  }
  const next = { ...values }
  if (!serviceHasOwnPrice(values)) {
    delete next.formatDurationPrices
    delete next.durationPrices
  } else if (values.offeredPairs !== undefined && offeredPairs(values)) {
    const draft = formatRows(values, true)
    if (!draft.length) return next
    const rows = draft.filter(row => offeredLengths(values, row.format).includes(row.minutes))
    next.formatDurationPrices = JSON.stringify(rows)
    if (missingLessonPrice(next, next)) return next
    // Older readers require one rate per length. Never choose between conflicting formats.
    const lengths = serviceDurations(values)
    const rates = lengths.flatMap(minutes => {
      const prices = new Set(rows.filter(row => row.minutes === minutes).map(row => row.price))
      return prices.size === 1 ? [{ minutes, price: [...prices][0] }] : []
    })
    if (rates.length === lengths.length) next.durationPrices = JSON.stringify(rates)
    else delete next.durationPrices
  }
  return next
}

export function missingLessonPrice(service: PriceValues, source: PriceValues) {
  if (service.offeredPairs !== undefined && !offeredPairs(service)) return 'Check the lesson formats and lengths.'
  if (source.formatDurationPrices === undefined && (service.offeredPairs === undefined || !serviceHasOwnPrice(service) && source.basis !== 'Per scheduled lesson')) return null
  for (const format of lessonFormats.filter(item => selection(service.formats).includes(item.id))) {
    const rows = service.offeredPairs !== undefined && serviceHasOwnPrice(service)
      ? formatRows(source).filter(row => row.format === format.id) : lessonRatesFor(source, format.id)
    for (const minutes of offeredLengths(service, format.id)) {
      if (!rows.some(row => row.minutes === minutes) && !(format.id === 'private' && !source.durationPrices &&
        !formatRows(source).some(row => row.format === 'private') && !serviceHasOwnPrice(source) && /^\d{1,7}(\.\d{1,2})?$/.test(source.price))) {
        return `Set a ${format.label.toLowerCase()} price for ${minutes} minutes for ${service.name}.`
      }
    }
  }
  return null
}

/** A length the service no longer offers cannot keep a price of its own: dropping the length drops
 *  its price, so changing lesson lengths never blocks a save with a message about a length that is gone. */
export function trimServiceRates(values: Record<string, string>, durations: string): string {
  const lengths = serviceDurations({ durations })
  return JSON.stringify(serviceDurationRates(values).filter(rate => lengths.includes(rate.minutes)))
}
/**
 * The lengths a school teaches, set once in School details. Everything that offers lengths reads this,
 * so a school that runs 30 and 60 is never asked to price a 45 it will never teach. A blank answer
 * returns nothing and callers fall back rather than inventing a set.
 */
export function schoolLessonLengths(values: Record<string, string> | undefined): number[] {
  const raw = String(values?.lessonLengths ?? '').trim()
  if (!raw) return []
  return [...new Set(raw.split(',').map(value => Number(value.trim())).filter(minutes => Number.isInteger(minutes) && minutes >= 5 && minutes <= 480))].sort((a, b) => a - b)
}
/** Blank ages mean the class takes anyone. The owner's words: all ages. */
export function serviceAgeLabel(values: Record<string, string>): string {
  const min = String(values.minAge ?? '').trim(), max = String(values.maxAge ?? '').trim()
  return min && max ? `${min}–${max}` : 'All ages'
}
/** What a plan reads as for one class: a class with its own price quotes that price, never one
 *  it will not be charged. The plan record itself is untouched. */
export function planLabelFor(plan: { values: Record<string, string> }, serviceValues: Record<string, string>): string {
  if (serviceHasOwnPrice(serviceValues) && serviceValues.formatDurationPrices && plan.values.basis === 'Per scheduled lesson') return pricingName({ ...plan.values, ...serviceValues, durationPrices: serviceValues.durationPrices })
  const rates = serviceDurationRates(serviceValues)
  if (!serviceHasOwnPrice(serviceValues) || !rates.length) return pricingName(plan.values)
  // Whatever the plan's shape, the number shown is what this class charges.
  const prices = rates.map(rate => rate.price ? plainAmount(rate.price) : 'No price').join(' / ')
  const billed = plan.values.kind === 'Subscription' ? ` per lesson, billed ${BILLED[plan.values.cadence] || 'monthly'}` : ' per lesson'
  return [prices + billed, ...extrasLabel(plan.values)].join(', ')
}
/** True only when a class really does carry its own price. Drives one sentence on the plan. */
export function classPricesVary(services: SetupRecord[]): boolean {
  return services.some(service => serviceHasOwnPrice(service.values))
}
type BulkChecks = Record<string, boolean | 'mixed'>
function bulkChecks(services: SetupRecord[], key: 'planIds' | 'levelIds', ids: string[]): BulkChecks {
  const links = services.map(service => selection(service.values[key]))
  return Object.fromEntries(ids.map(id => {
    const count = links.filter(row => row.includes(id)).length
    return [id, count === 0 ? false : count === links.length ? true : 'mixed']
  }))
}
export function bulkPlanStates(services: SetupRecord[], plans: SetupRecord[]) {
  return bulkChecks(services, 'planIds', plans.map(plan => plan.id))
}
export function bulkLevelStates(services: SetupRecord[], enabled: string[]) {
  return bulkChecks(services, 'levelIds', enabled)
}
export function editedChecks(initial: BulkChecks, current: BulkChecks) {
  const edited = Object.keys(initial).filter(id => current[id] !== initial[id])
  return { removed: edited.filter(id => current[id] === false), added: edited.filter(id => current[id] === true) }
}
/** What one bulk edit changes. A field left out is not touched. */
export type ServiceBulkChanges = { formats?: string[]; scheduling?: string[]; levelIds?: string[]; initialLevelIds?: string[]; planIds?: string[]; initialPlanIds?: string[] }
export function hasSchoolLevel(values: Record<string, string>, enabled: string[]): boolean {
  const offered = selection(values.levelIds)
  return offered.some(id => enabled.includes(id)) && offered.every(id => levelIds.includes(id))
}
/** Applies a bulk edit to one service. A field left out of the change is not touched. */
export function mergeServiceValues(values: Record<string, string>, changes: ServiceBulkChanges): Record<string, string> {
  const next = { ...values }
  if (changes.formats) next.formats = JSON.stringify(changes.formats)
  if (changes.scheduling) next.scheduling = JSON.stringify(changes.scheduling)
  if (changes.levelIds) {
    const { levelIds: selected, initialLevelIds: initial } = changes
    if (!initial) next.levelIds = JSON.stringify(selected)
    else {
      const current = selection(values.levelIds)
      const kept = current.filter(id => !initial.includes(id) || selected.includes(id))
      const added = selected.filter(id => !initial.includes(id) && !current.includes(id))
      if (kept.length !== current.length || added.length) next.levelIds = JSON.stringify([...kept, ...added])
    }
  }
  const { planIds, initialPlanIds } = changes
  if (planIds) {
    // The bulk form starts with one service's choices. Replay only the changed
    // checkboxes against each service, preserving its other links and order.
    let assigned = planIds
    if (initialPlanIds) {
      const current = selection(values.planIds)
      const kept = current.filter(id => !initialPlanIds.includes(id) || planIds.includes(id))
      const added = planIds.filter(id => !initialPlanIds.includes(id) && !current.includes(id))
      if (kept.length === current.length && !added.length) return next
      assigned = [...kept, ...added]
    }
    next.planIds = JSON.stringify(assigned)
    // Older services show the school-price switch as on without storing its value.
    if (assigned.length && !next.ownPrice) next.ownPrice = ownPriceChoices[0]
  }
  return next
}
export function pricingSummary(values: Record<string, string>): string {
  const rates = durationRates(values)
  return rates.length ? rates.map(rate => `${rate.minutes} min: ${rate.price ? `$${Number(rate.price).toFixed(2)} USD` : 'Price not set'}`).join(' · ') + ` · ${values.cadence}` : `$${Number(values.price).toFixed(2)} USD · ${values.basis} · ${values.cadence}`
}
export function pricingFields(values: Record<string, string>): SetupField[] {
  const subscription = values.kind === 'Subscription'
  return setupAreas.find(area => area.id === 'plans')!.fields.filter(field => {
    if (field.key === 'price' && durationRates(values).length) return false
    if (['cadence', 'first', 'basis'].includes(field.key)) return subscription
    if (field.key === 'visits') return ['Lesson pack', 'Prepaid term'].includes(values.kind)
    return true
  }).map(field => field.key === 'first' ? { ...field, options: values.basis === 'Per scheduled lesson'
    ? ['Remaining scheduled lessons', 'Full amount']
    : ['Full amount', 'Prorate by calendar days', 'Prorate by scheduled lessons'] } : field)
}
export function normalizePricing(values: Record<string, string>): Record<string, string> {
  const next = { ...values }
  delete next.discount
  delete next.service
  if (next.kind !== 'Subscription') { next.cadence = 'Once'; next.basis = 'Fixed amount'; delete next.first }
  else {
    if (!['Monthly', 'Weekly', 'Every two weeks'].includes(next.cadence)) next.cadence = 'Monthly'
    const options = pricingFields(next).find(field => field.key === 'first')!.options!
    if (!options.includes(next.first)) next.first = options[0]
  }
  if (!['Lesson pack', 'Prepaid term'].includes(next.kind)) delete next.visits
  else if (!next.visits) next.visits = '10'
  next.name = pricingName(next)
  return next
}
export const discountFields = [
  { key: 'staffMember', label: 'Family · active staff member', type: 'choice', unit: '', min: 0, options: ['Yes', 'No'], description: 'The student is a staff member or belongs to an active staff member’s household.' },
  { key: 'familyStudents', label: 'Has another actively enrolled student in the same family', type: 'number', unit: 'students', min: 0, description: 'Applies when two or more students in the family are actively enrolled. Paused, cancelled and pending enrollments do not count.' },
  { key: 'activeEnrollments', label: 'Student · active enrollments', type: 'number', unit: 'enrollments', min: 0, description: 'Count this student’s active enrollments, excluding pending, frozen and cancelled enrollments.' },
  { key: 'membershipMonths', label: 'Student · membership duration', type: 'number', unit: 'completed months', min: 0, description: 'Completed calendar months since this student’s recorded Member since date. Missing dates require data before eligibility can be determined.' },
  { key: 'ageYears', label: 'Student · age', type: 'number', unit: 'completed years', min: 0, description: 'Completed years since the student’s birthday, evaluated on the eligibility date.' },
  { key: 'lessonMinutes', label: 'Enrollment · lesson length', type: 'number', unit: 'minutes', min: 1, description: 'The lesson duration of the enrollment receiving the discount.' },
  { key: 'level', label: 'Enrollment · progression level', type: 'number', unit: 'level number', min: 1, description: 'The stable progression level number of the enrollment receiving the discount, not its editable display name.' },
  { key: 'frequency', label: 'Enrollment · frequency', type: 'choice', unit: '', min: 0, options: ['Weekly', 'One-off'], description: 'The recurring or one-off frequency of the enrollment receiving the discount.' },
  { key: 'status', label: 'Enrollment · status', type: 'choice', unit: '', min: 0, options: ['active', 'pending'], description: 'The status of the enrollment receiving the discount.' },
] as const
export type DiscountField = typeof discountFields[number]['key']
export const discountComparisons = [
  { value: 'gte', label: 'At least' }, { value: 'gt', label: 'More than' },
  { value: 'eq', label: 'Equals' }, { value: 'neq', label: 'Does not equal' },
  { value: 'lte', label: 'At most' }, { value: 'lt', label: 'Less than' },
] as const
export type DiscountCondition = { id: string; field: DiscountField; comparison: typeof discountComparisons[number]['value']; value: string }
export type DiscountPolicy = { combination: 'best' | 'combine'; order: 'percentage-first' | 'fixed-first' }
export type SetupDiscount = { tuitionScope?: 'additional' | 'teacher'; id: string; name: string; amount: string; unit: '%' | '$'; match: 'all' | 'any'; conditions: DiscountCondition[]; startsOn?: string; endsOn?: string }
export type DiscountFacts = Partial<Record<DiscountField, string>>
export function conditionComparisons(field: DiscountField) {
  return discountFields.find(item => item.key === field)?.type === 'choice' ? discountComparisons.filter(item => ['eq', 'neq'].includes(item.value)) : discountComparisons
}
export function newDiscountCondition(id: string, field: DiscountField = 'familyStudents'): DiscountCondition {
  const definition = discountFields.find(item => item.key === field)!
  return { id, field, comparison: definition.type === 'choice' ? 'eq' : 'gte', value: definition.type === 'choice' ? definition.options[0] : field === 'familyStudents' ? '2' : field === 'membershipMonths' ? '12' : String(definition.min) }
}
export function createDiscounts(experience: SetupExperience): SetupDiscount[] {
  return experience === 'new' ? [] : [{ id: 'family-discount', name: 'Sibling discount', amount: '10', unit: '%', match: 'all', conditions: [newDiscountCondition('family-size')] }, { id: 'staff-discount', name: 'Staff discount', amount: '50', unit: '%', match: 'all', conditions: [newDiscountCondition('staff-member', 'staffMember')] }]
}
export function validateDiscountCondition(condition: DiscountCondition): string | null {
  if (condition.field === 'familyStudents') return condition.comparison === 'gte' && condition.value === '2' ? null : 'Choose the family discount condition.'
  const definition = discountFields.find(item => item.key === condition.field)
  if (!definition || !conditionComparisons(condition.field).some(item => item.value === condition.comparison)) return 'Choose a valid field and comparison.'
  if (definition.type === 'choice') return (definition.options as readonly string[]).includes(condition.value) ? null : 'Choose a valid condition value.'
  return /^\d+$/.test(condition.value) && Number.isSafeInteger(Number(condition.value)) && Number(condition.value) >= definition.min ? null : `Enter a whole number of ${definition.unit}, at least ${definition.min}.`
}
export function validateDiscount(discount: SetupDiscount): string | null {
  if (discount.tuitionScope !== undefined && !['additional', 'teacher'].includes(discount.tuitionScope)) return 'Invalid tuition scope.'
  if (discount.tuitionScope === 'additional' && (discount.conditions.length !== 1 ||
      discount.conditions[0]?.field !== 'status' || discount.conditions[0].comparison !== 'eq' ||
      discount.conditions[0].value !== 'active')) return 'Additional tuition requires active enrollment.'
  if (!discount.name.trim()) return 'Enter a discount name.'
  for (const date of [discount.startsOn, discount.endsOn]) {
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date)) return 'Enter a valid discount date.'
  }
  if (discount.startsOn && discount.endsOn && discount.endsOn < discount.startsOn) return 'End date must be on or after the start date.'
  if (!['%', '$'].includes(discount.unit) || !/^\d+(\.\d{1,2})?$/.test(discount.amount) || !Number.isFinite(Number(discount.amount)) || Number(discount.amount) <= 0 || (discount.unit === '%' && Number(discount.amount) > 100)) return 'Enter a positive discount amount, up to 100 for a percentage.'
  if (!['all', 'any'].includes(discount.match)) return 'Choose whether all or any conditions must match.'
  if (!discount.conditions.length) return 'Add at least one eligibility condition.'
  for (const condition of discount.conditions) {
    const message = validateDiscountCondition(condition)
    if (message) return message
  }
  return null
}
export function discountConditionLabel(condition: DiscountCondition): string {
  const comparison = { gte: 'at least', gt: 'more than', eq: 'exactly', neq: 'not exactly', lte: 'at most', lt: 'fewer than' }[condition.comparison]
  const value = condition.value || '…'
  const plural = (singular: string) => `${value} ${singular}${condition.value === '1' ? '' : 's'}`
  switch (condition.field) {
    case 'staffMember': return `Applies when the student or their household ${condition.comparison === 'neq' ? 'does not match' : 'matches'} active staff membership: ${value}.`
    case 'familyStudents': return 'Has another actively enrolled student in the same family.'
    case 'activeEnrollments': return `Applies when a student has ${comparison} ${plural('active enrollment')}.`
    case 'membershipMonths': return `Applies when a student has been a member for ${comparison} ${plural('month')}.`
    case 'ageYears': return `Applies when a student is ${comparison} ${plural('year')} old.`
    case 'lessonMinutes': return `Applies when the lesson length is ${comparison} ${plural('minute')}.`
    case 'level': return `Applies when the progression level is ${comparison} ${value}.`
    case 'frequency': return `Applies when lessons are ${condition.comparison === 'neq' ? 'not ' : ''}${value.toLowerCase()}.`
    case 'status': return `Applies when the enrollment is ${condition.comparison === 'neq' ? 'not ' : ''}${value.toLowerCase()}.`
  }
}
export const discountValueLabels: Record<DiscountField, string> = {
  staffMember: 'Student or household has an active staff member',
  familyStudents: 'Number of students in the same family',
  activeEnrollments: 'Number of active enrollments per student',
  membershipMonths: 'Membership duration (months)',
  ageYears: 'Student age (years)',
  lessonMinutes: 'Lesson length (minutes)',
  level: 'Progression level number',
  frequency: 'Lesson frequency',
  status: 'Enrollment status',
}
export function evaluateDiscount(discount: SetupDiscount, facts: DiscountFacts, scope?: Partial<Record<'additional' | 'teacher', boolean>>): 'eligible' | 'not-eligible' | 'missing-data' {
  if (validateDiscount(discount)) return 'missing-data'
  if (discount.tuitionScope) {
    const eligible = scope?.[discount.tuitionScope]
    if (typeof eligible !== 'boolean') return 'missing-data'
    if (!eligible) return 'not-eligible'
  }
  const results = discount.conditions.map(condition => {
    const actual = facts[condition.field]
    if (actual === undefined || actual === '') return null
    if (condition.field === 'familyStudents') return /^\d+$/.test(actual) && Number.isSafeInteger(Number(actual)) ? Number(actual) >= 2 : null
    if (validateDiscountCondition({ ...condition, value: actual })) return null
    const definition = discountFields.find(item => item.key === condition.field)!
    const a = definition.type === 'number' ? Number(actual) : actual
    const b = definition.type === 'number' ? Number(condition.value) : condition.value
    switch (condition.comparison) {
      case 'eq': return a === b
      case 'neq': return a !== b
      case 'gte': return a >= b
      case 'gt': return a > b
      case 'lte': return a <= b
      case 'lt': return a < b
    }
  })
  if (discount.match === 'all' && results.includes(false)) return 'not-eligible'
  if (discount.match === 'any' && results.includes(true)) return 'eligible'
  if (results.includes(null)) return 'missing-data'
  return discount.match === 'all' ? 'eligible' : 'not-eligible'
}
export function eventStaffMinimum(values: Record<string, string>): number {
  return values.requiresStaff === 'Yes' && /^[1-9]\d{0,2}$/.test(values.minimumStaff ?? '') ? Number(values.minimumStaff) : 0
}

export function visibleFields(area: SetupArea, values: Record<string, string>) {
  if (area.id === 'services' && values.bookingKind === 'order') {
    if (!values.name?.trim() || values.name.trim().length > 90) return 'Enter a service name of up to 90 characters.'
    return orderPrice(values, values.orderBasis === 'hour' ? '60' : '1') ? null : 'Choose the pricing basis and invoice timing and enter a positive rate.'
  }
  if (area.id === 'eventTypes' && values.requiresStaff !== 'Yes') return area.fields.filter(field => field.key !== 'minimumStaff')
  return area.id === 'plans' ? pricingFields(values) : area.id === 'policies' ? area.fields.filter(field => !['closure', 'start', 'end'].includes(field.key)) : area.fields
}
export function validateSetup(area: SetupArea, values: Record<string, string>): string | null {
  if (area.id === 'services' && values.bookingKind === 'order') {
    if (!values.name?.trim() || values.name.trim().length > 90) return 'Enter a service name of up to 90 characters.'
    return orderPrice(values, values.orderBasis === 'hour' ? '60' : '1') ? null : 'Choose the pricing basis and invoice timing and enter a positive rate.'
  }
  if (area.id === 'eventTypes' && values.requiresStaff === 'Yes' && !eventStaffMinimum(values)) return 'Enter a minimum of 1 to 999 staff.'
  const scheduled = values.kind === 'Subscription' && values.basis === 'Per scheduled lesson'
  if (area.id === 'services' && (values.offeredPairs !== undefined || values.defaultFormat !== undefined)) {
    if (!offeredPairs(values)) return 'Offer at least one length for each selected format and one format for each selected length.'
    if (values.offeredPairs !== undefined && serviceHasOwnPrice(values) && values.formatDurationPrices === undefined) return 'Set a price for each offered format and length.'
  }
  if (area.id === 'plans' || area.id === 'services') {
    if (values.formatDurationPrices !== undefined) {
      const rows = formatRows(values)
      if (!rows.length) return 'Enter one valid price per format and length, with up to two decimal places.'
      if (area.id === 'plans' && !scheduled) return 'Clear format prices before changing the pricing basis.'
      if (area.id === 'services') {
        if (!serviceHasOwnPrice(values) || rows.some(row => !offeredLengths(values, row.format).includes(row.minutes))) return 'Clear prices for formats or lengths this service no longer offers.'
        const missing = missingLessonPrice(values, values)
        if (missing) return missing
      }
    }
    if (area.id === 'plans' && scheduled && values.durationPrices && !priceRows(values.durationPrices, false)) return 'Set a valid price for each lesson duration, with no duplicate durations.'
  }
  if (area.id === 'locations') { const hoursError = academyHoursError(values.hours); if (hoursError) return hoursError }
  // TeacherEditor owns structured assignments, locations and the shared availability
  // calendar. Its legacy summary fields are not editable inputs or required data.
  const fields = visibleFields(area, values).filter(item => area.id !== 'teachers' || item.key === 'name' || (item.key === 'service' && values.assignments === undefined) || (item.key === 'location' && values.locationIds === undefined))
  for (const item of (area.id === 'policies' && values.timelyAction !== undefined ? [] : fields)) {
    const value = values[item.key]?.trim() || ''
    if (!value && !item.optional) return `Enter ${item.label.toLowerCase()}.`
    if (value && item.options && !item.options.includes(value)) return `Choose ${item.label.toLowerCase()}.`
    if (value && item.type === 'number' && (!Number.isFinite(Number(value)) || Number(value) < 0 || (!['price', 'fee', 'deposit'].includes(item.key) && !Number.isInteger(Number(value))))) return `Check ${item.label.toLowerCase()}.`
    if (value && ['capacity', 'visits'].includes(item.key) && Number(value) < 1) return 'Enter a positive capacity or lesson count.'
    if (item.key === 'discount' && Number(value) > 100) return 'Discount cannot exceed 100%.'
    if (value && ['price', 'fee', 'deposit'].includes(item.key) && !/^\d+(\.\d{1,2})?$/.test(value)) return 'Enter amounts with no more than two decimal places.'
    if (value && item.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Enter a valid contact email.'
  }
  if (area.id === 'services' && !values.durations.split(',').every(v => /^\d+$/.test(v.trim()) && Number(v) >= 5 && Number(v) <= 480)) return 'Enter lesson lengths from 5 to 480 minutes, separated by commas.'
  if (area.id === 'services') {
    const formats = selection(values.formats)
    if (!formats.length || formats.some(id => !lessonFormats.some(format => format.id === id))) return 'Choose at least one lesson format.'
    if (!selection(values.scheduling).length || selection(values.scheduling).some(value => !schedulingOptions.includes(value))) return 'Choose an available scheduling option.'
    if (!hasSchoolLevel(values, levelIds)) return 'Choose at least one school level.'
    const minText = String(values.minAge ?? '').trim(), maxText = String(values.maxAge ?? '').trim()
    if (minText || maxText) {
      if (!/^\d+$/.test(minText) || !/^\d+$/.test(maxText)) return 'Enter both ages, or leave them blank for all ages.'
      const minAge = Number(minText), maxAge = Number(maxText)
      if (minAge < 1 || maxAge > 120) return 'Enter ages between 1 and 120.'
      if (minAge >= maxAge) return 'The minimum age must be lower than the maximum age.'
    }
    // A service with its own price must price every length it offers, and no others.
    if (serviceHasOwnPrice(values) && values.offeredPairs !== undefined && values.durationPrices && !priceRows(values.durationPrices, false)) return 'Set a valid price for each lesson duration.'
    if (serviceHasOwnPrice(values) && values.offeredPairs === undefined) {
      const lengths = serviceDurations(values)
      const rates = serviceDurationRates(values)
      const priced = new Map(rates.map(rate => [rate.minutes, rate.price]))
      if (!priceRows(values.durationPrices, false) || !lengths.length || new Set(rates.map(rate => rate.minutes)).size !== rates.length || rates.some(rate => !lengths.includes(rate.minutes)) || lengths.some(minutes => !/^\d+(\.\d{1,2})?$/.test(priced.get(minutes) || ''))) return 'Set a price for each lesson length this service offers.'
    }
  }
  if (area.id === 'school' && String(values.lessonLengths ?? '').trim()) {
    const parsed = schoolLessonLengths(values)
    const written = String(values.lessonLengths).split(',').map(value => value.trim()).filter(Boolean)
    if (!parsed.length || parsed.length !== new Set(written.map(Number)).size || written.some(value => !/^\d+$/.test(value))) return 'Enter lesson lengths in minutes, separated by commas.'
  }
  if (area.id === 'school' && levelIds.some(id => !(values[id] ?? defaultLevelNames[id])?.trim())) return 'Enter a name for each school level.'
  if (area.id === 'teachers') {
    const scheduleError = validateTeacherExceptions(values)
    if (scheduleError) return scheduleError
    if (values.locationIds) {
      try { const ids = JSON.parse(values.locationIds); if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !id.trim())) return 'Choose at least one teaching location.' } catch { return 'Choose teaching locations.' }
    }
    if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return 'Enter a valid teacher email.'
    if (values.assignments) {
      try {
        const assignments = JSON.parse(values.assignments)
        if (!Array.isArray(assignments) || !assignments.length || assignments.some(item => !item.serviceId || !Number.isInteger(item.maxLevel) || item.maxLevel < 1 || item.maxLevel > levelIds.length)) return 'Choose a teaching assignment and maximum level.'
      } catch { return 'Check teaching assignments.' }
    }
    if (values.availability) {
      try {
        const blocks = JSON.parse(values.availability)
        if (!Array.isArray(blocks) || blocks.some(item => !item || !Number.isInteger(item.day) || item.day < 0 || item.day > 6 || !Number.isInteger(item.from) || !Number.isInteger(item.to) || item.from < 360 || item.to > 1320 || item.to <= item.from)) return 'Set availability between 6am and 10pm, with end times after start times.'
        if (blocks.some((item, index) => blocks.some((other, otherIndex) => index !== otherIndex && item.day === other.day && item.from < other.to && other.from < item.to))) return 'Availability blocks on the same day cannot overlap.'
      } catch { return 'Check weekly availability.' }
    }
    if (values.availability === undefined && values.days) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(values.from) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(values.to) || values.to <= values.from) return 'End time must be after start time.'
      if (!values.days.split(',').every(day => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].includes(day.trim()))) return 'Check weekly availability.'
    }
  }
  if (area.id === 'plans' && values.kind !== 'Subscription' && (values.cadence !== 'Once' || values.basis !== 'Fixed amount')) return 'Choose Once for a single lesson, pack or prepaid term.'
  if (area.id === 'policies' && (values.closure || values.start || values.end) && (!values.closure?.trim() || !values.start || !values.end || values.end < values.start)) return 'Enter a closure name and a valid start/end date range.'
  if (area.id === 'policies' && values.closures) {
    try {
      const rows = JSON.parse(values.closures)
      if (!Array.isArray(rows) || rows.some(row => !row.name?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(row.start) || !/^\d{4}-\d{2}-\d{2}$/.test(row.end) || !Number.isFinite(Date.parse(row.start)) || !Number.isFinite(Date.parse(row.end)) || row.end < row.start || !row.location)) return 'Complete each closure with a name, valid dates and location.'
    } catch { return 'Check closure dates.' }
  }
  return null
}
export function validateRooms(rooms: SetupRoom[], serviceIds: string[]): string | null {
  for (const [index, room] of rooms.entries()) {
    if (room.conferenceUrl) {
      try { if (new URL(room.conferenceUrl).protocol !== 'https:') return `Use an HTTPS online lesson link for room ${index + 1}.` }
      catch { return `Enter a valid online lesson link for room ${index + 1}.` }
    }
    if (!room.name.trim()) return `Enter a name for room ${index + 1}.`
    if (!/^\d+$/.test(room.capacity) || Number(room.capacity) < 1) return `Enter a positive capacity for room ${index + 1}.`
    if (!room.allServices && room.serviceIds.some(id => !serviceIds.includes(id))) return `Choose available services for room ${index + 1}.`
  }
  return null
}

/** Saved workspaces predate the offering catalogues, so fill only the missing areas. */
export function withPackagedOfferings(data: Record<string, SetupRecord[]>): Record<string, SetupRecord[]> {
  const next = { ...data }
  for (const id of ['groupTypes', 'eventTypes']) {
    if (!next[id]?.length) next[id] = (setupAreas.find(area => area.id === id)?.records || []).map(record => ({ ...record, values: { ...record.values } }))
  }
  return next
}

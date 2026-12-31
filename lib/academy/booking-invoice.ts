import { timeMinutes } from '../scheduling-policy'
import { bookingOnDate, configuredBlocks, overlap, parseSchedule } from './booking-time'
import type { CalendarBooking } from './academy-calendar-booking'
import {
  teacherAvailabilityForDate,
  teacherWeekAvailability,
  type SetupRecord,
  type TeacherAvailability,
  type TeacherDateOverride,
  type TeacherTimeOff,
  type TeacherWeekSchedule,
} from '../school-setup-content'
import { invoiceServices } from '../contact-invoice-services'
import { UUID_PATTERN } from '../band-creation-draft'

type Setup = Record<string, SetupRecord[]>
export type BookingInvoice = {
  tenant: string
  booking: string
  payer?: string
  account: string
  option: string
  cents: number
  due: string
}
export type InvoiceBooking = (booking: CalendarBooking, invoice: BookingInvoice) => Promise<string | null>

// A catalogue entry without a booking category must have a real one-time rate.
// Room hire and lessons keep their own scheduling requirements.
export function serviceOptions(setup: Setup) {
  return setup.services.filter(service => {
    const kind = service.values.bookingKind
    if (kind && kind !== 'service') return false
    const rates = invoiceServices({ ...setup, services: [service] })
    return rates.some(rate => rate.cents !== null || kind === 'service')
  })
}

export function bookingRates(setup: Setup, booking: CalendarBooking) {
  if (!['studio', 'rehearsal', 'service'].includes(booking.kind) || booking.repeat !== 'once' ||
      booking.status !== 'Scheduled' || !Number.isSafeInteger(booking.duration) || booking.duration < 1) return []
  const rooms = setup.locations.flatMap(l => l.rooms ?? []).filter(r => r.id === booking.roomId)
  if (booking.kind === 'service') {
    const services = serviceOptions(setup).filter(s => s.id === booking.serviceId)
    if (!booking.serviceId || services.length !== 1 || (booking.roomId && (rooms.length !== 1 ||
        (!rooms[0].allServices && !rooms[0].serviceIds.includes(booking.serviceId))))) return []
    const service = services[0]
    return invoiceServices({ ...setup, services })
      .filter(rate => (rate.minutes === booking.duration || (!rate.minutes && !service.values.durations?.trim())) &&
        (rate.cents !== null || service.values.bookingKind === 'service'))
      .map(rate => ({ ...rate, service: service.id }))
  }
  if (rooms.length !== 1) return []
  const room = rooms[0]
  const kind = booking.kind === 'studio' ? 'room' : 'rehearsal'
  return setup.services.flatMap(service => {
    if (service.values.bookingKind !== kind || (!room.allServices && !room.serviceIds.includes(service.id))) return []
    return invoiceServices({ ...setup, services: [service] })
      .filter(item => item.minutes === booking.duration || (!item.minutes && !service.values.durations?.trim()))
      .map(item => ({ ...item, service: service.id }))
  })
}

function validDay(value: string) {
  return typeof value === 'string' && /^20\d\d-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value
}

function occupied(booking: CalendarBooking, other: CalendarBooking) {
  if (other.kind === 'block' && other.publicOnly) return false
  if (!bookingOnDate(other, booking.date)) return false
  const shared = (booking.roomId && other.roomId === booking.roomId) || (booking.teacherId && other.teacherId === booking.teacherId)
  if (!shared) return false
  if (typeof other.time !== 'string' || !Number.isSafeInteger(other.duration) || other.duration <= 0) return true
  const start = timeMinutes(booking.time)
  const otherStart = timeMinutes(other.time)
  return !Number.isFinite(otherStart) || overlap(start, start + booking.duration, otherStart, otherStart + other.duration)
}

function closedForBooking(setup: Setup, booking: CalendarBooking) {
  const policy = setup.policies?.[0]?.values || {}
  const roomLocation = booking.roomId
    ? setup.locations?.find(loc => (loc.rooms ?? []).some(r => r.id === booking.roomId))?.id
    : undefined
  const closureLocation = booking.locationId || roomLocation
  const closures = parseSchedule<{ start: string; end: string; location: string }[]>(policy.closures, [])
  if (closures.some(item => booking.date >= item.start && booking.date <= item.end &&
      (!closureLocation || item.location === 'all' || item.location === closureLocation))) return true
  if (policy.start && policy.end && booking.date >= policy.start && booking.date <= policy.end) return true
  return false
}

function staffUnavailableForBooking(setup: Setup, booking: CalendarBooking) {
  if (!booking.teacherId) return false
  const teacher = setup.teachers?.find(t => t.id === booking.teacherId)
  if (!teacher) return true
  const values = teacher.values || {}
  const hasSavedSchedule = Boolean(
    values.availability || values.availabilityWeeks || values.availabilityOverrides || values.timeOff || values.days,
  )
  if (!hasSavedSchedule) return false
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  const base = parseSchedule<TeacherAvailability[]>(
    values.availability,
    days.flatMap((day, index) => values.days?.includes(day)
      ? [{ id: `legacy:${index}`, day: index, from: timeMinutes(values.from || '09:00'), to: timeMinutes(values.to || '21:00') }]
      : []),
  )
  const blocks = teacherAvailabilityForDate(
    teacherWeekAvailability(base, parseSchedule<TeacherWeekSchedule[]>(values.availabilityWeeks, []), booking.date),
    parseSchedule<TeacherDateOverride[]>(values.availabilityOverrides, []),
    parseSchedule<TeacherTimeOff[]>(values.timeOff, []),
    booking.date,
  )
  const from = timeMinutes(booking.time)
  const to = from + booking.duration
  return !blocks.some(block => from >= block.from && to <= block.to)
}

export function bookingCharge(setup: Setup, booking: CalendarBooking, invoice: BookingInvoice, existing: CalendarBooking[]) {
  if (!invoice || !booking || typeof invoice.account !== 'string' || !UUID_PATTERN.test(invoice.account) ||
      (invoice.payer !== undefined && (typeof invoice.payer !== 'string' || !UUID_PATTERN.test(invoice.payer))) ||
      invoice.booking !== booking.id || typeof invoice.booking !== 'string' || !invoice.booking || invoice.booking.length > 100 ||
      !validDay(invoice.due) || !validDay(booking.date) || !/^(?:[01]\d|2[0-3]):(?:00|30)$/.test(booking.time) ||
      booking.duration < 30 || (booking.duration % 30 !== 0 && (booking.kind !== 'service' || booking.duration % 15 !== 0 || !setup.services.some(s => s.id === booking.serviceId && s.values.durations?.split(',').some(n => Number(n) === booking.duration)))) ||
      (booking.kind === 'studio' && !setup.teachers?.some(t => t.id === booking.teacherId && Number(t.values.engineeringLevel) >= 1)) ||
      (booking.kind === 'service' && booking.teacherId && !setup.teachers?.some(t => t.id === booking.teacherId)) ||
      timeMinutes(booking.time) < 360 || timeMinutes(booking.time) + booking.duration > 1320 ||
      closedForBooking(setup, booking) ||
      staffUnavailableForBooking(setup, booking) ||
      configuredBlocks(setup).some(b => occupied(booking, b)) ||
      existing.some(b => !b || b.id === booking.id || occupied(booking, b)) ||
      !Number.isSafeInteger(invoice.cents) || invoice.cents < 1 || invoice.cents > 999999999) return null
  const rates = bookingRates(setup, booking).filter(r => r.id === invoice.option)
  if (rates.length !== 1 || (rates[0].cents !== null && rates[0].cents !== invoice.cents)) return null
  const { description, service } = rates[0]
  return { account: invoice.account, ...(invoice.payer && { payer: invoice.payer }), booking: booking.id, service, description, cents: invoice.cents, due: invoice.due }
}

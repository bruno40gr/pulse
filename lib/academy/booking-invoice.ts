import { timeMinutes } from '../scheduling-policy'
import { bookingOnDate, configuredBlocks, overlap } from './booking-time'
import type { CalendarBooking } from './academy-calendar-booking'
import type { SetupRecord } from '../school-setup-content'
import { invoiceServices } from '../contact-invoice-services'
import { UUID_PATTERN } from '../band-creation-draft'

type Setup = Record<string, SetupRecord[]>
export type BookingInvoice = {
  tenant: string
  booking: string
  account: string
  option: string
  cents: number
  due: string
}
export type InvoiceBooking = (booking: CalendarBooking, invoice: BookingInvoice) => Promise<string | null>

export function bookingRates(setup: Setup, booking: CalendarBooking) {
  if (!['studio', 'rehearsal'].includes(booking.kind) || booking.repeat !== 'once' ||
      booking.status !== 'Scheduled' || !Number.isSafeInteger(booking.duration) || booking.duration < 1) return []
  const rooms = setup.locations.flatMap(l => l.rooms ?? []).filter(r => r.id === booking.roomId)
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
  const shared = other.roomId === booking.roomId || (booking.teacherId && other.teacherId === booking.teacherId)
  if (!shared) return false
  if (typeof other.time !== 'string' || !Number.isSafeInteger(other.duration) || other.duration <= 0) return true
  const start = timeMinutes(booking.time)
  const otherStart = timeMinutes(other.time)
  return !Number.isFinite(otherStart) || overlap(start, start + booking.duration, otherStart, otherStart + other.duration)
}

export function bookingCharge(setup: Setup, booking: CalendarBooking, invoice: BookingInvoice, existing: CalendarBooking[]) {
  if (!invoice || !booking || typeof invoice.account !== 'string' || !UUID_PATTERN.test(invoice.account) ||
      invoice.booking !== booking.id || typeof invoice.booking !== 'string' || !invoice.booking || invoice.booking.length > 100 ||
      !validDay(invoice.due) || !validDay(booking.date) || !/^(?:[01]\d|2[0-3]):(?:00|30)$/.test(booking.time) ||
      booking.duration < 30 || booking.duration % 30 !== 0 ||
      (booking.kind === 'studio' && !setup.teachers?.some(t => t.id === booking.teacherId && Number(t.values.engineeringLevel) >= 1)) ||
      timeMinutes(booking.time) < 360 || timeMinutes(booking.time) + booking.duration > 1320 ||
      configuredBlocks(setup).some(b => occupied(booking, b)) ||
      existing.some(b => !b || b.id === booking.id || occupied(booking, b)) ||
      !Number.isSafeInteger(invoice.cents) || invoice.cents < 1 || invoice.cents > 999999999) return null
  const rates = bookingRates(setup, booking).filter(r => r.id === invoice.option)
  if (rates.length !== 1 || (rates[0].cents !== null && rates[0].cents !== invoice.cents)) return null
  const { description, service } = rates[0]
  return { account: invoice.account, booking: booking.id, service, description, cents: invoice.cents, due: invoice.due }
}

import type { SetupRecord } from '../school-setup-content'
import type { CalendarBooking } from './academy-calendar-booking'

export function bookingOnDate(booking: CalendarBooking, date: string) {
  if (booking.status === 'Cancelled') return false
  if (booking.repeat !== 'weekly') return booking.date === date
  return date >= booking.date && date <= booking.until && new Date(`${date}T12:00:00Z`).getUTCDay() === new Date(`${booking.date}T12:00:00Z`).getUTCDay()
}

export const overlap = (from: number, to: number, start: number, end: number) => from < end && start < to

export function parseSchedule<T>(value: string | undefined, fallback: T): T { try { return value ? JSON.parse(value) as T : fallback } catch { return fallback } }
export function configuredBlocks(setup: Record<string, SetupRecord[]>): CalendarBooking[] {
  return (setup.resourceBlocks || []).map(record => parseSchedule<CalendarBooking | null>(record.values.booking, null)).filter((item): item is CalendarBooking => Boolean(item))
}

import { supabaseAdmin } from '@/lib/supabase/admin'

export type CalendarCancellation = {
  enrollment_id: string
  cancel_from: string
  reason: string
  series_count: number
  occurrences_cancelled: number
}

/** Ends the remaining operational schedule before an enrollment is marked ended. */
export async function cancelEnrollmentCalendar(
  tenantId: string,
  enrollmentId: string,
  cancelFrom: string,
  reason: string,
): Promise<CalendarCancellation> {
  const { data, error } = await supabaseAdmin.rpc('cancel_stale_enrollment_calendar', {
    p_tenant: tenantId,
    p_enrollment: enrollmentId,
    p_cancel_from: cancelFrom,
    p_reason: reason.slice(0, 2000),
  })
  if (error) throw new Error(`Calendar cancellation failed: ${error.message}`)
  if (!data || typeof data !== 'object') throw new Error('Calendar cancellation was not confirmed.')
  return data as CalendarCancellation
}

/** The first wall date after the subscription's inclusive end date. */
export function calendarCancelFrom(endDate: string | null | undefined): string | null {
  if (!endDate || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return null
  const date = new Date(`${endDate}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return null
  date.setUTCDate(date.getUTCDate() + 1)
  return `${date.toISOString().slice(0, 10)}T00:00:00`
}

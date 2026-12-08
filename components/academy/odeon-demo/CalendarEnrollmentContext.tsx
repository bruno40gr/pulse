'use client'

import { createContext, useContext } from 'react'
import type { EnrollmentDraftRecord } from '@/lib/academy/academy-enrollment-drafts'
import type { LessonChoice } from '@/lib/academy/academy-staff-enrollment'
import { makeupSlots, type MakeupSlotResolver } from '@/lib/academy/academy-makeup-preview'

/** Local demo adapter; both existing enrollment surfaces use the same commands. */
export const CalendarEnrollmentContext = createContext<{
  openBooking?: (initial?: import('./CalendarBookingModal').BookingPrefill) => void
  services?: readonly import('../content-studio-prototype/school-setup/setup-content').SetupRecord[]
  save: (record: EnrollmentDraftRecord, complete: boolean, actor: 'staff' | 'family', accountId?: string) => void
  availability: (date: string, time: string, lesson: LessonChoice, siblings?: readonly LessonChoice[]) => readonly { name: string }[]
  teachers: readonly { name: string; instruments: string[] }[]
  rescheduleAvailability?: MakeupSlotResolver
} | null>(null)
export const useCalendarEnrollment = () => useContext(CalendarEnrollmentContext)
export const useRescheduleAvailability = () => useContext(CalendarEnrollmentContext)?.rescheduleAvailability || makeupSlots
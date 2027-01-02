'use client'

import { ParentPortal as Portal, type PreviewProps } from '@/components/parent-portal/ParentPortal'
import { useRescheduleAvailability } from '@/components/academy/odeon-demo/CalendarEnrollmentContext'
import { applyParentPortalAction, applyParentScheduleAction, parentPortalProjection } from '@/lib/academy/academy-parent-portal'
import { absenceEligible, expandPreviewCalendar, previewCalendarLessons, makeupPreviewNow, recordPreviewAbsence } from '@/lib/academy/academy-makeup-preview'
import { Cards, PayInvoiceForm } from './WorkspaceManagement'
import { ParentEnrollmentQueue } from './ParentEnrollmentQueue'
import { MakeupWorkspace } from './MakeupWorkspace'
import { FamilyReschedule } from './FamilyReschedule'
import { cancelFamilyLessons, commitFamilyMoves } from '@/lib/academy/family-reschedule'
import { MoveLesson } from './MoveLesson'

export function ParentPortal(props: PreviewProps) {
  const resolveSlots = useRescheduleAvailability()
  return <Portal {...props} preview={{
    resolveSlots, applyParentPortalAction, applyParentScheduleAction, parentPortalProjection,
    absenceEligible, expandPreviewCalendar, previewCalendarLessons, makeupPreviewNow, recordPreviewAbsence,
    Cards, PayInvoiceForm, ParentEnrollmentQueue, MakeupWorkspace, MoveLesson, FamilyReschedule, cancelFamilyLessons, commitFamilyMoves,
  }} />
}

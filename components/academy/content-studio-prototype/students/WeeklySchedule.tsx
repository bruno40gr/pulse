'use client'

import type { ComponentProps } from 'react'
import { WeeklySchedule as Schedule } from '@/components/parent-portal/WeeklySchedule'
import type { FamilyPreviewData } from '@/lib/academy/academy-family-preview'
import { makeupPreviewNow, previewCalendarLessons, type PreviewMakeup } from '@/lib/academy/academy-makeup-preview'

type Props = Omit<ComponentProps<typeof Schedule>, 'records' | 'today'> & { data: FamilyPreviewData; makeups: PreviewMakeup[] }
export function WeeklySchedule({ data, makeups, ...props }: Props) {
  return <Schedule {...props} today={makeupPreviewNow.slice(0, 10)}
    records={previewCalendarLessons(data, makeups, { ...props.location, teacher: '' })} />
}

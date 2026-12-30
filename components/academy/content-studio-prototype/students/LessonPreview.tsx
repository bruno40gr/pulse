'use client'

import type { ComponentProps } from 'react'
import { LessonPreview as Lesson } from '@/components/parent-portal/LessonPreview'
import { absenceEligible } from '@/lib/academy/academy-makeup-preview'
export function LessonPreview(props: Omit<ComponentProps<typeof Lesson>, 'eligible'>) {
  return <Lesson {...props} eligible={absenceEligible(props.lesson.date, props.lesson.time)} />
}

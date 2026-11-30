import { Suspense } from 'react'
import SchoolWeekCalendar from './SchoolWeekCalendar'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

export const metadata = { title: 'Calendar' }

export default function Page() {
  return <Suspense fallback={<LoadingSkeleton label="Loading school calendar" />}><SchoolWeekCalendar /></Suspense>
}

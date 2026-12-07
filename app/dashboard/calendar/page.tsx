import { Suspense } from 'react'
import SchoolWeekCalendar from './SchoolWeekCalendar'
import { CalendarWorkspaceSkeleton } from '@/components/ui/WorkspaceSkeletons'

export const metadata = { title: 'Calendar' }

export default function Page() {
  return <Suspense fallback={<CalendarWorkspaceSkeleton />}><SchoolWeekCalendar /></Suspense>
}

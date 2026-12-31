import { Suspense } from 'react'
import SchoolWeekCalendar from './SchoolWeekCalendar'
import { CalendarWorkspaceSkeleton } from '@/components/ui/WorkspaceSkeletons'

export const metadata = { title: 'Calendar' }

export default function Page() {
  return <Suspense fallback={<CalendarWorkspaceSkeleton />}><SchoolWeekCalendar financialReview={process.env.ENABLE_SCHEDULING_FINANCIAL_CONSEQUENCES === 'true'} /></Suspense>
}

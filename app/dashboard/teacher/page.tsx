import { Suspense } from 'react'
import TeacherDay from './TeacherDay'
import { TeachingDaySkeleton } from '@/components/ui/WorkspaceSkeletons'

export const metadata = { title: 'Teacher day' }

export default function Page() {
  return <Suspense fallback={<TeachingDaySkeleton />}><TeacherDay /></Suspense>
}

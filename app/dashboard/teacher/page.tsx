import { Suspense } from 'react'
import TeacherDay from './TeacherDay'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

export const metadata = { title: 'Teacher day' }

export default function Page() {
  return <Suspense fallback={<LoadingSkeleton label="Loading teaching day" />}><TeacherDay /></Suspense>
}

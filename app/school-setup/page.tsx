import { Suspense } from 'react'
import SchoolOnboardingWorkspace from '@/components/school-setup/SchoolOnboardingWorkspace'
import { SchoolSetupSkeleton } from './SchoolSetupSkeleton'

export const metadata = { title: 'School onboarding' }

export default function Page() {
  return <Suspense fallback={<SchoolSetupSkeleton />}><SchoolOnboardingWorkspace /></Suspense>
}

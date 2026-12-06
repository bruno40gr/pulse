import { Suspense } from 'react'
import SchoolOnboardingWorkspace from '@/components/school-setup/SchoolOnboardingWorkspace'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

export const metadata = { title: 'School onboarding' }

export default function Page() {
  return <Suspense fallback={<LoadingSkeleton label="Loading school settings" />}><SchoolOnboardingWorkspace /></Suspense>
}

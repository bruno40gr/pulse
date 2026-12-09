import { Suspense } from 'react'
import SchoolOnboardingWorkspace from '@/components/school-setup/SchoolOnboardingWorkspace'
import { SchoolSetupSkeleton } from '@/components/school-setup/SchoolSetupSkeleton'

export const metadata = { title: 'School onboarding' }

export default function Page() {
  return <Suspense fallback={<SchoolSetupSkeleton />}><SchoolOnboardingWorkspace eventsEnabled={process.env.ENABLE_OPERATIONAL_EVENTS === 'true'} /></Suspense>
}

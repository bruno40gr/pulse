import DemoWorkspace from '@/beta-source/app/odeon-demo/DemoWorkspace'
import { Suspense } from 'react'
import ConnectedSchoolOnboarding from '@/components/calendar/ConnectedSchoolOnboarding'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

export const metadata = { title: 'Odeon · School onboarding sandbox', robots: { index: false, follow: false } }

export default function Page() { return <Suspense fallback={<LoadingSkeleton label="Loading school onboarding" />}>{process.env.NEXT_PUBLIC_ENABLE_CONNECTED_SCHOOL_ONBOARDING === 'true' ? <ConnectedSchoolOnboarding /> : <DemoWorkspace onboarding />}</Suspense> }
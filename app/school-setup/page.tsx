import { Suspense } from 'react'
import DemoWorkspace from '@/beta-source/app/odeon-demo/DemoWorkspace'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

export const metadata = { title: 'School onboarding' }

export default function Page() {
  return <Suspense fallback={<LoadingSkeleton label="Loading school settings" />}><DemoWorkspace account onboarding /></Suspense>
}

import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import EventsWorkspace from '@/components/events/EventsWorkspace'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'

export const metadata = { title: 'Events' }

export default function EventsPage() {
  if (process.env.ENABLE_OPERATIONAL_EVENTS !== 'true') notFound()
  return <PageContainer><Suspense fallback={<><PageHeader title="Events" /><LoadingSkeleton label="Loading events" /></>}><EventsWorkspace /></Suspense></PageContainer>
}
'use client'

import { useSearchParams } from 'next/navigation'
import { OperationalEvents } from './OperationalEvents'

export default function EventsWorkspace() {
  const params = useSearchParams()
  const tenant = params.get('tenant') || ''
  const event = params.get('event_id') || undefined
  const instructor = params.get('instructor_id') || undefined
  return <OperationalEvents key={`${tenant}:${event || ''}:${instructor || ''}`} tenant={tenant} initialEvent={event} instructor={instructor} />
}
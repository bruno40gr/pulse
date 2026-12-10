'use client'

import { useEffect, useState } from 'react'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { Notice } from '@/components/ui/Notice'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { eventAgeRange, eventCapacity, eventDateRange, eventTimeRange, eventWhere } from '@/lib/events/event-presentation'
import { eventRequest, type Catalogue, type SavedEvent, type Staffing } from './event-api'
import { restoreEventDraft, type StoredEventDraft, type EventDraftState } from '@/lib/events/event-drafts'
import { EventPoster } from './EventPoster'

export function EventDetails({ event, catalogue, tenant }: { event: SavedEvent; catalogue: Catalogue; tenant: string }) {
  const [data, setData] = useState<{ configuration: EventDraftState; staffing: Staffing } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      eventRequest<StoredEventDraft>(tenant, { drafts: true, draftId: event.id, signal: controller.signal }),
      eventRequest<Staffing>(tenant, { eventId: event.id, staffing: true, signal: controller.signal }),
    ]).then(([saved, staffing]) => {
      if (!controller.signal.aborted) setData({ configuration: restoreEventDraft(saved).data, staffing })
    }).catch(failure => { if (!controller.signal.aborted) setError(failure.message) })
    return () => controller.abort()
  }, [tenant, event.id])
  if (error) return <Notice variant="error">{error}</Notice>
  if (!data) return <LoadingSkeleton label="Loading event details" />
  const configuration = data.configuration
  const location = catalogue.locations.find(item => item.id === event.location_id)
  const rooms = configuration.activities.flatMap(activity => activity.multipleRooms ? activity.rooms || [activity.room] : [activity.room])
  const when = `${eventDateRange(event.starts_on, event.through_date)}, ${eventTimeRange(event.starts_at, event.duration_minutes)}${configuration.dailySchedule?.days.length ? ` · ${configuration.dailySchedule.days.join(', ')}` : ''}`
  return <DenseSectionPanel><EventPoster name={event.name} typeName={event.event_type_name} image={configuration.image}
    description={configuration.description || event.notes} where={eventWhere(catalogue.school_name, location?.name, rooms)} when={when}
    instructors={data.staffing.assigned} capacity={eventCapacity(configuration.activities, event.capacity)} ageRange={eventAgeRange(configuration.activities)} tenant={tenant} /></DenseSectionPanel>
}

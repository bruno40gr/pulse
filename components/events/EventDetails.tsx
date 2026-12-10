'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { DetailField } from '@/components/ui/DetailField'
import { Avatar } from '@/components/ui/Avatar'
import { PersonName } from '@/components/ui/PersonName'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { Notice } from '@/components/ui/Notice'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { getStaffAvatarUrl } from '@/lib/staff-avatars'
import { radius, spacing, typography } from '@/lib/tokens'
import { eventDateRange, eventTimeRange } from '@/lib/events/event-presentation'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { eventRequest, type Catalogue, type SavedEvent, type Staffing } from './event-api'
import { restoreEventDraft, type StoredEventDraft, type EventDraftState } from '@/lib/events/event-drafts'

const stack = { display: 'grid', gap: spacing['3xl'] }

export function EventDetails({ event, catalogue, tenant, instructor }: { event: SavedEvent; catalogue: Catalogue; tenant: string; instructor?: string }) {
  const [configuration, setConfiguration] = useState<EventDraftState | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    eventRequest<StoredEventDraft>(tenant, { drafts: true, draftId: event.id, signal: controller.signal }).then(saved => {
      if (!controller.signal.aborted) { setConfiguration(restoreEventDraft(saved).data); setLoaded(true) }
    }).catch(failure => {
      if (!controller.signal.aborted) { setError(failure.message); setLoaded(true) }
    })
    return () => controller.abort()
  }, [tenant, event.id])
  const location = catalogue.locations.find(item => item.id === event.location_id)
  const room = location?.rooms.find(item => item.id === event.room_id)
  if (!loaded) return <LoadingSkeleton label="Loading event details" />
  return <DenseSectionPanel title="Overview" headingLevel="h2"><div style={stack}>
    {error && <Notice variant="error">{error}</Notice>}
    {configuration?.image && <Image src={configuration.image} alt={event.name} width={960} height={540} unoptimized style={{ width: '100%', height: 'auto', borderRadius: radius.lg }} />}
    {(configuration?.description || event.notes) && <p style={{ ...typography.body, fontSize: typography.sizeLg, fontWeight: typography.weightMedium, margin: 0, whiteSpace: 'pre-wrap' }}>{configuration?.description || event.notes}</p>}
    <FieldGrid>
      <DetailField label="Event type" value={event.event_type_name} />
      <DetailField label="Event name" value={event.name} />
      <DetailField label="Location" value={location?.name ?? event.location_id} />
      <DetailField label="Room" value={configuration ? [...new Set(configuration.activities.flatMap(activity => activity.multipleRooms ? activity.rooms || [activity.room] : [activity.room]).filter(Boolean))].join(', ') || 'To be assigned' : room?.name || event.room_id || 'To be assigned'} />
    </FieldGrid>
    <section style={{ display: 'grid', gap: spacing.md }}>
      <SectionTitle as="h3" variant="card">Event schedule</SectionTitle>
      <p style={{ ...typography.body, margin: 0 }}>{eventDateRange(event.starts_on, event.through_date)}</p>
      <p style={{ ...typography.body, margin: 0 }}>{eventTimeRange(event.starts_at, event.duration_minutes)}</p>
      {configuration?.dailySchedule?.days.length ? <p style={{ ...typography.bodySmall, margin: 0 }}>{configuration.dailySchedule.days.join(', ')}</p> : null}
    </section>
    <DetailField label="Capacity" value={String(event.capacity)} />
    <EventStaffing key={event.id} tenant={tenant} eventId={event.id} instructor={instructor} />
  </div></DenseSectionPanel>
}
function EventStaffing({ tenant, eventId, instructor }: { tenant: string; eventId: string; instructor?: string }) {
  const [data, setData] = useState<Staffing | null>(null)
  const [choices, setChoices] = useState<string[]>([])
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    eventRequest<Staffing>(tenant, { eventId, staffing: true, signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return
      setData(result)
      const preselected = result.instructors.find(item => item.id === instructor && !result.assigned.some(person => person.id === item.id))
      setChoices(preselected ? [preselected.id] : [])
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message) })
    return () => controller.abort()
  }, [tenant, eventId, instructor, retry])
  async function save(action: 'assign' | 'remove', instructorIds: string[]) {
    if (!data || !instructorIds.length || busy) return
    setBusy(true)
    setError('')
    try {
      let current = data
      for (const instructorId of instructorIds) {
        current = await eventRequest<Staffing>(tenant, { eventId, staffing: true, body: { action, instructor_id: instructorId, revision: current.revision } })
        setData(current)
        setChoices(selected => selected.filter(id => id !== instructorId))
      }
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  if (!data) return error ? <div><Notice variant="error">{error}</Notice><Button variant="secondary" onClick={() => { setError(''); setRetry(n => n + 1) }}>Try again</Button></div> : <LoadingSkeleton label="Loading event instructor" />
  const minimum = data.event.minimum_staff || 0
  const cancelled = data.event.status === 'cancelled'
  const available = data.instructors.filter(item => !data.assigned.some(person => person.id === item.id))
  return <form onSubmit={event => { event.preventDefault(); void save('assign', choices) }} style={{ display: 'grid', gap: spacing.xl }}>
    <DetailField label="Staffing" value={minimum ? `${data.assigned.length} of ${minimum} assigned` : `${data.assigned.length} assigned`} />
    {data.assigned.map(person => <div key={person.id} style={{ display: 'flex', alignItems: 'center', gap: spacing.md }}>
      <Avatar firstName={person.name.split(' ')[0]} lastName={person.name.split(' ').slice(1).join(' ')} src={getStaffAvatarUrl(tenant, person.name)} />
      <PersonName roleVariant="instructor">{person.name}</PersonName>
      {!cancelled && <Button type="button" variant="ghost" style={{ marginLeft: 'auto' }} aria-label={`Remove ${person.name}`} disabled={busy} onClick={() => void save('remove', [person.id])}>Remove</Button>}
    </div>)}
    {!cancelled && <MultiSelect label="Instructor" ariaLabel="Instructor" value={choices} disabled={busy} onChange={setChoices}
      options={available.map(item => ({ value: item.id, label: item.name }))} />}
    {error && <Notice variant="error">{error}</Notice>}
    {!cancelled && <div><Button type="submit" variant="secondary" disabled={busy || !choices.length}>{busy ? 'Saving…' : 'Save instructor'}</Button></div>}
  </form>
}

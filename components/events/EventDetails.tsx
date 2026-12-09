'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Notice } from '@/components/ui/Notice'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { spacing } from '@/lib/tokens'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { eventRequest, type Catalogue, type SavedEvent, type Staffing } from './event-api'

const stack = { display: 'grid', gap: spacing.lg }
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`

export function EventDetails({ event, catalogue, tenant, instructor }: { event: SavedEvent; catalogue: Catalogue; tenant: string; instructor?: string }) {
  const location = catalogue.locations.find(item => item.id === event.location_id)
  const room = location?.rooms.find(item => item.id === event.room_id)
  return <DenseSectionPanel title="Overview" headingLevel="h2"><div style={stack}>
    <FieldGrid><Input label="Event type" value={event.event_type_name} readOnly /><Input label="Event name" value={event.name} readOnly /></FieldGrid>
    <FieldGrid><Input label="Location" value={location?.name ?? event.location_id} readOnly /><Input label="Room" value={room?.name ?? event.room_id} readOnly /></FieldGrid>
    <SectionTitle as="h3" variant="card">Event schedule</SectionTitle>
    <FieldGrid><Input label="Start date" value={event.starts_on} readOnly /><Input label="End date" value={event.through_date} readOnly /></FieldGrid>
    <FieldGrid><Input label="Start time" value={event.starts_at.slice(0, 5)} readOnly /><Input label="End time" value={clock(minutes(event.starts_at) + event.duration_minutes)} readOnly /></FieldGrid>
    <Input label="Capacity" value={event.capacity} readOnly />
    <EventStaffing key={event.id} tenant={tenant} eventId={event.id} instructor={instructor} />
    {event.notes && <Textarea label="Description" value={event.notes} readOnly />}
  </div></DenseSectionPanel>
}
function EventStaffing({ tenant, eventId, instructor }: { tenant: string; eventId: string; instructor?: string }) {
  const [data, setData] = useState<Staffing | null>(null)
  const [choice, setChoice] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    eventRequest<Staffing>(tenant, { eventId, staffing: true, signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return
      setData(result)
      setChoice(result.instructors.find(item => item.id === instructor && !result.assigned.some(person => person.id === item.id))?.id || '')
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message) })
    return () => controller.abort()
  }, [tenant, eventId, instructor, retry])
  async function save(action: 'assign' | 'remove', instructorId: string) {
    if (!data || !instructorId || busy) return
    setBusy(true)
    setError('')
    try {
      const next = await eventRequest<Staffing>(tenant, { eventId, staffing: true, body: { action, instructor_id: instructorId, revision: data.revision } })
      setData(next)
      setChoice('')
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  if (!data) return error ? <div><Notice variant="error">{error}</Notice><Button variant="secondary" onClick={() => { setError(''); setRetry(n => n + 1) }}>Try again</Button></div> : <LoadingSkeleton label="Loading event instructor" />
  const minimum = data.event.minimum_staff || 0
  const cancelled = data.event.status === 'cancelled'
  const available = data.instructors.filter(item => !data.assigned.some(person => person.id === item.id))
  return <form onSubmit={event => { event.preventDefault(); void save('assign', choice) }} style={{ display: 'grid', gap: spacing.sm }}>
    <Input label="Staffing" readOnly value={minimum ? `${data.assigned.length} of ${minimum} assigned` : `${data.assigned.length} assigned`} />
    {data.assigned.map(person => <FieldGrid key={person.id}>
      <Input label="Assigned instructor" readOnly value={person.name} />
      {!cancelled && <div><Button type="button" variant="secondary" aria-label={`Remove ${person.name}`} disabled={busy} onClick={() => void save('remove', person.id)}>Remove</Button></div>}
    </FieldGrid>)}
    {!cancelled && <Select label="Instructor" value={choice} disabled={busy} onChange={event => setChoice(event.target.value)}>
      <option value="">To be assigned</option>
      {available.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </Select>}
    {error && <Notice variant="error">{error}</Notice>}
    {!cancelled && <div><Button type="submit" variant="secondary" disabled={busy || !choice}>{busy ? 'Saving…' : 'Save instructor'}</Button></div>}
  </form>
}

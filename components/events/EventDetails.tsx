'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Notice } from '@/components/ui/Notice'
import { PageHeader } from '@/components/ui/PageHeader'
import { RadioOptionGroup } from '@/components/ui/RadioOptionGroup'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { spacing } from '@/lib/tokens'
import { useSchoolNavigationGuard } from '@/lib/use-school-navigation-guard'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { eventRequest, type Catalogue, type SavedEvent, type Staffing } from './event-api'

const stack = { display: 'grid', gap: spacing.lg }
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`

export function EventDetails(props: { catalogue: Catalogue; event: SavedEvent; tenant: string; instructor?: string } | { catalogue: Catalogue; tenant: string; onClose: () => void; onSaved: (event: SavedEvent) => void }) {
  return 'event' in props ? <SavedDetails {...props} /> : <CreateEvent {...props} />
}

function SavedDetails({ event, catalogue, tenant, instructor }: { event: SavedEvent; catalogue: Catalogue; tenant: string; instructor?: string }) {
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

function CreateEvent({ catalogue, tenant, onClose, onSaved }: { catalogue: Catalogue; tenant: string; onClose: () => void; onSaved: (event: SavedEvent) => void }) {
  const [draft, setDraft] = useState({ name: '', type: '', location: '', room: '', fromDate: '', toDate: '', from: '', to: '', capacity: '', notes: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const id = useRef<string | null>(null)
  const saving = useRef(false)
  const dirty = Object.values(draft).some(Boolean)
  useSchoolNavigationGuard(dirty || busy, false, 'Discard unsaved event changes?')
  const location = catalogue.locations.find(item => item.id === draft.location)
  const change = (key: keyof typeof draft, value: string) => setDraft(current => ({ ...current, [key]: value, ...(key === 'location' ? { room: '' } : {}) }))

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving.current) return
    const duration = minutes(draft.to) - minutes(draft.from)
    if (!draft.type) { setError('Choose an event type.'); return }
    if (!Number.isInteger(duration) || duration < 30 || duration % 30 || minutes(draft.from) % 30 || minutes(draft.from) < 360 || minutes(draft.to) > 1320) {
      setError('Choose start and end times in 30-minute steps between 06:00 and 22:00.'); return
    }
    id.current ??= crypto.randomUUID()
    saving.current = true
    setBusy(true)
    setError('')
    try {
      const result = await eventRequest<{ event: SavedEvent }>(tenant, { body: {
        id: id.current, name: draft.name.trim(), event_type_id: draft.type, location_id: draft.location, room_id: draft.room,
        starts_on: draft.fromDate, through_date: draft.toDate || draft.fromDate, starts_at: draft.from,
        duration_minutes: duration, capacity: Number(draft.capacity), notes: draft.notes,
      } })
      onSaved(result.event)
    } catch (failure) { setError((failure as Error).message) }
    finally { saving.current = false; setBusy(false) }
  }

  function close() { if (!saving.current && (!dirty || window.confirm('Discard unsaved event changes?'))) onClose() }
  return <form onSubmit={save} style={stack}>
    <PageHeader title="Create event" onBack={close} backLabel="Back to events" right={<Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save event'}</Button>} />
    {error && <Notice variant="error">{error}</Notice>}
    <DenseSectionPanel title="Overview" headingLevel="h2"><fieldset disabled={busy} style={{ ...stack, margin: 0, padding: 0, border: 0, minWidth: 0 }}>
      <RadioOptionGroup label="Event type" value={draft.type} options={catalogue.event_types.map(type => ({ id: type.id, label: type.name, description: type.description }))} onChange={value => change('type', value)} />
      <Input label="Event name" required maxLength={200} value={draft.name} onChange={event => change('name', event.target.value)} />
      <Textarea label="Description" maxLength={2000} value={draft.notes} onChange={event => change('notes', event.target.value)} />
      <FieldGrid>
        <Select label="Location" required value={draft.location} onChange={event => change('location', event.target.value)}><option value="">Choose a location</option>{catalogue.locations.filter(item => item.rooms.length).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select>
        <Select label="Room" required disabled={!location} value={draft.room} onChange={event => change('room', event.target.value)}><option value="">Choose a room</option>{location?.rooms.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select>
      </FieldGrid>
      <SectionTitle as="h3" variant="card">Event schedule</SectionTitle>
      <FieldGrid><Input label="Start date" type="date" required value={draft.fromDate} onChange={event => change('fromDate', event.target.value)} /><Input label="End date" type="date" min={draft.fromDate || undefined} value={draft.toDate} onChange={event => change('toDate', event.target.value)} /></FieldGrid>
      <FieldGrid><Input label="Start time" type="time" step={1800} min="06:00" max="21:30" required value={draft.from} onChange={event => change('from', event.target.value)} /><Input label="End time" type="time" step={1800} min="06:30" max="22:00" required value={draft.to} onChange={event => change('to', event.target.value)} /></FieldGrid>
      <FieldGrid columns={1}><Input label="Capacity" type="number" min={1} max={5000} step={1} required value={draft.capacity} onChange={event => change('capacity', event.target.value)} /></FieldGrid>
      <Input label="Instructor" readOnly value="To be assigned" />
    </fieldset></DenseSectionPanel>
  </form>
}
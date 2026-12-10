'use client'

import { useEffect, useRef, useState } from 'react'
import { eventBookingProposal } from '@/lib/events/event-booking-proposal'
import EventWorkflowEditor from '@/components/academy/content-studio-prototype/event-explorer/EventWorkflowEditor'
import { eventAcademy, eventDraftState, restoreEventDraft, type EventWorkflowDraft, type StoredEventDraft } from '@/lib/events/event-drafts'
import { useSchoolNavigationGuard } from '@/lib/use-school-navigation-guard'
import { FocusedWorkspace } from '@/components/ui/FocusedWorkspace'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'
import { eventRequest, type Catalogue, type SavedEvent, type Staffing } from './event-api'
import { EventPoster } from './EventPoster'
import { EventSummary } from './EventSummary'
import { EventStaffing } from './EventStaffing'
import { eventAgeRange, eventCapacity, eventDateRange, eventTimeRange, eventWhere } from '@/lib/events/event-presentation'

export function EventDraftEditor({ initial, revision, catalogue, tenant, onSaved, editing = false, instructor }: {
  initial: EventWorkflowDraft; revision: number; catalogue: Catalogue; tenant: string; onSaved: () => void; editing?: boolean; instructor?: string
}) {
  const [dirty, setDirty] = useState(false)
  const [checking, setChecking] = useState(initial)
  const [roomFeedback, setRoomFeedback] = useState('')
  const [staffing, setStaffing] = useState<Staffing | null>(null)
  const [staffingError, setStaffingError] = useState('')
  const currentRevision = useRef(revision)
  const saving = useRef(false)
  const guard = useSchoolNavigationGuard(dirty, false, 'Discard unsaved event changes?')
  useEffect(() => {
    if (!editing) return
    const controller = new AbortController()
    eventRequest<Staffing>(tenant, { eventId: initial.id, staffing: true, signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setStaffing(data) })
      .catch(error => { if (!controller.signal.aborted) setStaffingError(error.message) })
    return () => controller.abort()
  }, [tenant, initial.id, editing])
  useEffect(() => {
    setRoomFeedback('')
    if (checking.step !== 1) return
    const state = eventDraftState(checking)
    try { eventBookingProposal(state, catalogue) } catch { return }
    const location = catalogue.locations.find(location => location.name === state.location)
    const capacityWarning = state.activities.some(activity => {
      const names = activity.multipleRooms ? activity.rooms?.length ? activity.rooms : [activity.room] : [activity.room]
      const rooms = names.filter(Boolean).map(name => location?.rooms.find(room => room.name === name))
      return rooms.length > 0 && rooms.every(room => room?.capacity && Number(room.capacity) > 0) &&
        rooms.reduce((total, room) => total + Number(room?.capacity), 0) < activity.capacity
    }) ? 'Session capacity exceeds the selected rooms’ capacity.' : ''
    const controller = new AbortController()
    setRoomFeedback(capacityWarning || 'Checking room availability…')
    const timer = window.setTimeout(() => { void eventRequest<{ available: boolean }>(tenant, { drafts: true, draftId: state.id, signal: controller.signal,
      body: { state, revision: currentRevision.current, complete: true, editing, preflight: true } })
      .then(() => { if (!controller.signal.aborted) setRoomFeedback(capacityWarning) })
      .catch(failure => { if (!controller.signal.aborted) setRoomFeedback(failure.message) }) }, 350)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [checking, catalogue, tenant, editing])
  async function save(record: EventWorkflowDraft) {
    if (editing) return complete(record)
    if (saving.current) return
    saving.current = true
    try {
      const result = await eventRequest<StoredEventDraft>(tenant, { drafts: true, draftId: record.id,
        body: { state: eventDraftState(record), revision: currentRevision.current } })
      restoreEventDraft(result)
      if (result.id !== record.id || result.revision !== currentRevision.current + 1) throw new Error('The event draft save could not be confirmed. Reopen it before saving again.')
      currentRevision.current = result.revision
      setDirty(false)
      onSaved()
    } finally { saving.current = false }
  }
  async function complete(record: EventWorkflowDraft) {
    if (saving.current) return
    saving.current = true
    try {
      const result = await eventRequest<{ event: SavedEvent; revision: number }>(tenant, { drafts: true, draftId: record.id,
        body: { state: eventDraftState(editing && staffing ? { ...record, data: { ...record.data,
          activities: record.data.activities.map(activity => ({ ...activity, teacher: staffing.assigned.some(person => person.name === activity.teacher) ? activity.teacher : '' })) } } : record), revision: currentRevision.current, complete: true, ...(editing ? { editing: true } : {}) } })
      if (result.event?.id !== record.id || result.revision !== currentRevision.current + 1) throw new Error('The event booking could not be confirmed. Reopen it before saving again.')
      currentRevision.current = result.revision
      setDirty(false)
      onSaved()
    } finally { saving.current = false }
  }
  const academy = eventAcademy(catalogue)
  const event = checking.data
  const schedule = event.dailySchedule
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
  const when = `${eventDateRange(event.start, event.end)}${schedule ? `, ${eventTimeRange(schedule.from, minutes(schedule.to) - minutes(schedule.from))} · ${schedule.days.join(', ')}` : ''}`
  const instructors = editing ? staffing?.assigned ?? [] : [...new Set(event.activities.map(activity => activity.teacher).filter(Boolean))].map(name => ({ id: name, name }))
  if (editing && !staffing) return <FocusedWorkspace>{staffingError ? <Notice variant="error">{staffingError}</Notice> : <LoadingSkeleton label="Loading event editor" />}</FocusedWorkspace>
  return <FocusedWorkspace>{guard}<EventWorkflowEditor initial={initial} context={{ academy, people: [], staffIds: (catalogue.staff ?? []).map(person => person.id), events: [] }}
    staff={catalogue.staff ?? []} locations={catalogue.locations.map(location => ({ id: location.id, values: { name: location.name },
      rooms: location.rooms.map(room => ({ id: room.id, name: room.name, capacity: room.capacity ?? '', serviceIds: [] })) }))}
    staffingTargets={Object.fromEntries(catalogue.event_types.map(type => [type.id, type.minimum_staff]))}
    editing={editing} staffingEditor={editing ? <EventStaffing tenant={tenant} eventId={initial.id} instructor={instructor} onChange={setStaffing} /> : undefined}
    review={<EventSummary framePoster={false} event={event} when={when} instructorNames={instructors.map(person => person.name)} poster={<EventPoster label="Event preview" name={event.name} typeName={catalogue.event_types.find(type => type.id === event.typeId)?.name} image={event.image} description={event.description}
      where={eventWhere(catalogue.school_name, event.location, event.activities.flatMap(activity => activity.multipleRooms ? activity.rooms || [activity.room] : [activity.room]))} when={when} instructors={instructors}
      capacity={eventCapacity(event.activities, 0)} ageRange={eventAgeRange(event.activities)} tenant={tenant} />} />}
    publishingEnabled={false} title={editing ? 'Edit event' : undefined} roomFeedback={roomFeedback} onUpdate={record => { setDirty(true); setChecking(record) }} onSave={save} onComplete={complete} /></FocusedWorkspace>
}
'use client'

import { useEffect, useRef, useState } from 'react'
import { eventBookingProposal } from '@/lib/events/event-booking-proposal'
import EventWorkflowEditor from '@/components/academy/content-studio-prototype/event-explorer/EventWorkflowEditor'
import { eventAcademy, eventDraftState, restoreEventDraft, type EventWorkflowDraft, type StoredEventDraft } from '@/lib/events/event-drafts'
import { useSchoolNavigationGuard } from '@/lib/use-school-navigation-guard'
import { FocusedWorkspace } from '@/components/ui/FocusedWorkspace'
import { eventRequest, type Catalogue, type SavedEvent } from './event-api'

export function EventDraftEditor({ initial, revision, catalogue, tenant, onSaved, editing = false }: {
  initial: EventWorkflowDraft; revision: number; catalogue: Catalogue; tenant: string; onSaved: () => void; editing?: boolean
}) {
  const [dirty, setDirty] = useState(false)
  const [checking, setChecking] = useState(initial)
  const [roomFeedback, setRoomFeedback] = useState('')
  const currentRevision = useRef(revision)
  const saving = useRef(false)
  const guard = useSchoolNavigationGuard(dirty, false, 'Discard unsaved event changes?')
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
        body: { state: eventDraftState(record), revision: currentRevision.current, complete: true, ...(editing ? { editing: true } : {}) } })
      if (result.event?.id !== record.id || result.revision !== currentRevision.current + 1) throw new Error('The event booking could not be confirmed. Reopen it before saving again.')
      currentRevision.current = result.revision
      setDirty(false)
      onSaved()
    } finally { saving.current = false }
  }
  const academy = eventAcademy(catalogue)
  return <FocusedWorkspace>{guard}<EventWorkflowEditor initial={initial} context={{ academy, people: [], staffIds: (catalogue.staff ?? []).map(person => person.id), events: [] }}
    staff={catalogue.staff ?? []} locations={catalogue.locations.map(location => ({ id: location.id, values: { name: location.name },
      rooms: location.rooms.map(room => ({ id: room.id, name: room.name, capacity: room.capacity ?? '', serviceIds: [] })) }))}
    staffingTargets={Object.fromEntries(catalogue.event_types.map(type => [type.id, type.minimum_staff]))}
    publishingEnabled={false} title={editing ? 'Edit event' : undefined} roomFeedback={roomFeedback} onUpdate={record => { setDirty(true); setChecking(record) }} onSave={save} onComplete={complete} /></FocusedWorkspace>
}
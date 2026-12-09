'use client'

import { useRef, useState } from 'react'
import EventWorkflowEditor from '@/components/academy/content-studio-prototype/event-explorer/EventWorkflowEditor'
import { eventAcademy, eventDraftState, restoreEventDraft, type EventWorkflowDraft, type StoredEventDraft } from '@/lib/events/event-drafts'
import { useSchoolNavigationGuard } from '@/lib/use-school-navigation-guard'
import { eventRequest, type Catalogue, type SavedEvent } from './event-api'

export function EventDraftEditor({ initial, revision, catalogue, tenant, onSaved }: {
  initial: EventWorkflowDraft; revision: number; catalogue: Catalogue; tenant: string; onSaved: () => void
}) {
  const [dirty, setDirty] = useState(false)
  const currentRevision = useRef(revision)
  const saving = useRef(false)
  const guard = useSchoolNavigationGuard(dirty, false, 'Discard unsaved event changes?')
  async function save(record: EventWorkflowDraft) {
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
        body: { state: eventDraftState(record), revision: currentRevision.current, complete: true } })
      if (result.event?.id !== record.id || result.revision !== currentRevision.current + 1) throw new Error('The event booking could not be confirmed. Reopen it before saving again.')
      currentRevision.current = result.revision
      setDirty(false)
      onSaved()
    } finally { saving.current = false }
  }
  const academy = eventAcademy(catalogue)
  return <>{guard}<EventWorkflowEditor initial={initial} context={{ academy, people: [], staffIds: (catalogue.staff ?? []).map(person => person.id), events: [] }}
    staff={catalogue.staff ?? []} locations={catalogue.locations.map(location => ({ id: location.id, values: { name: location.name },
      rooms: location.rooms.map(room => ({ id: room.id, name: room.name, capacity: '', serviceIds: [] })) }))}
    publishingEnabled={false} onUpdate={() => setDirty(true)} onSave={save} onComplete={complete} /></>
}
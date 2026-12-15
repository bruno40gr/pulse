'use client'

import { useEffect, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'
import { PageHeader } from '@/components/ui/PageHeader'
import { PersonName } from '@/components/ui/PersonName'
import { Tabs } from '@/components/ui/Tabs'
import { spacing } from '@/lib/tokens'
import { EventDetails } from './EventDetails'
import { EventParticipants, type ParticipantView } from './EventParticipants'
import { eventRequest, type EventPage, type SavedEvent } from './event-api'
import { createEventDraft, restoreEventDraft, type EventDraftSummary, type EventWorkflowDraft, type StoredEventDraft } from '@/lib/events/event-drafts'
import { EventDraftEditor } from './EventDraftEditor'
import { eventDateRange } from '@/lib/events/event-presentation'

const tabs: { key: 'details' | ParticipantView; label: string }[] = [{ key: 'details', label: 'Details' }, { key: 'participants', label: 'Participants' }, { key: 'prospects', label: 'Prospects' }, { key: 'attendance', label: 'Attendance' }, { key: 'communications', label: 'Communications' }]

export function OperationalEvents({ tenant, initialEvent, instructor }: { tenant: string; initialEvent?: string; instructor?: string }) {
  const [page, setPage] = useState<EventPage | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [selected, setSelected] = useState<SavedEvent | null>(null)
  const [drafts, setDrafts] = useState<EventDraftSummary[] | null>(null)
  const [activeDraft, setActiveDraft] = useState<{ record: EventWorkflowDraft; revision: number; editing?: boolean } | null>(null)
  const [openingDraft, setOpeningDraft] = useState(false)
  const [tab, setTab] = useState<'details' | ParticipantView>('participants')
  const [opening, setOpening] = useState(Boolean(initialEvent))
  const [composing, setComposing] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      eventRequest<EventPage>(tenant, { signal: controller.signal }),
      eventRequest<{ drafts: EventDraftSummary[] }>(tenant, { drafts: true, signal: controller.signal }),
    ]).then(([result, savedDrafts]) => {
      if (!controller.signal.aborted) {
        setPage(result); setDrafts(savedDrafts.drafts)
        setSelected(current => current ? result.events.find(event => event.id === current.id) || current : null)
      }
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message) })
    return () => controller.abort()
  }, [tenant, retry])

  useEffect(() => {
    if (!initialEvent) return
    const controller = new AbortController()
    eventRequest<{ event: SavedEvent }>(tenant, { eventId: initialEvent, staffing: true, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setSelected(result.event)
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message)
    }).finally(() => { if (!controller.signal.aborted) setOpening(false) })
    return () => controller.abort()
  }, [initialEvent, tenant])

  async function loadMore(offset: number) {
    if (loadingMore) return
    setLoadingMore(true)
    setError('')
    try {
      const next = await eventRequest<EventPage>(tenant, { offset })
      setPage(current => current && ({ ...next, events: [...new Map([...current.events, ...next.events].map(item => [item.id, item])).values()] }))
    } catch (failure) { setError((failure as Error).message) }
    finally { setLoadingMore(false) }
  }

  function open(event: SavedEvent) { setSelected(event); setTab('participants') }
  async function openDraft(id: string, editing = false) {
    if (openingDraft) return
    setOpeningDraft(true)
    setError('')
    try {
      const saved = await eventRequest<StoredEventDraft>(tenant, { drafts: true, draftId: id })
      if (saved.id !== id) throw new Error('This event draft could not be opened. Please try again.')
      const record = restoreEventDraft(saved)
      setActiveDraft({ record: editing ? { ...record, parentId: id, step: 0 } : record, revision: saved.revision, editing })
    } catch (failure) { setError((failure as Error).message) }
    finally { setOpeningDraft(false) }
  }
  if (!page || drafts === null || opening || openingDraft) return <div style={{ display: 'grid', gap: spacing.lg, minWidth: 0 }}>
    <PageHeader title="Events" />
    {error ? <><Notice variant="error">{error}</Notice><div><Button variant="secondary" onClick={() => { setError(''); setRetry(n => n + 1) }}>Try again</Button></div></> : <LoadingSkeleton label="Loading events" />}
  </div>

  if (activeDraft) return <EventDraftEditor key={activeDraft.record.id} initial={activeDraft.record} revision={activeDraft.revision} editing={activeDraft.editing} instructor={instructor} tenant={tenant} catalogue={page} onSaved={() => {
    const editedEvent = activeDraft.editing ? selected : null
    setError('')
    setPage(null)
    setRetry(n => n + 1)
    setDrafts(null)
    setActiveDraft(null)
    setSelected(editedEvent)
    if (editedEvent) setTab('details')
  }} />

  if (selected) return <div style={{ display: 'grid', gap: spacing['2xl'], minWidth: 0 }}>
    <div style={{ display: 'grid', gap: spacing.xl }}>
    <PageHeader title={composing ? 'Compose message' : selected.name} breadcrumbs={[{ label: 'Events', onClick: () => { setComposing(false); setSelected(null) } }, ...(composing ? [{ label: selected.name, onClick: () => window.history.back() }] : [])]} right={!composing && selected.status === 'scheduled' ? <Button variant="secondary" onClick={() => void openDraft(selected.id, true)}>Edit event</Button> : undefined} />
    {!composing && <Tabs scrollable items={tabs} activeKey={tab} onChange={setTab} ariaLabel="Event sections" />}
    </div>
    {tab === 'details' ? <EventDetails key={selected.id} catalogue={page} tenant={tenant} event={selected} /> : <EventParticipants key={selected.id} tenant={tenant} eventId={selected.id} view={tab} onViewChange={setTab} onComposeChange={setComposing} />}
  </div>

  const hasSetup = page.event_types.length > 0 && page.locations.length > 0
  const rows: ({ id: string; kind: 'event'; event: SavedEvent } | { id: string; kind: 'draft'; draft: EventDraftSummary })[] = [
    ...page.events.map(event => ({ id: event.id, kind: 'event' as const, event })),
    ...drafts.filter(draft => !page.events.some(event => event.id === draft.id)).map(draft => ({ id: draft.id, kind: 'draft' as const, draft })),
  ]
  return <div style={{ display: 'grid', gap: spacing.lg, minWidth: 0 }}>
    <PageHeader title="Events" right={<Button onClick={() => setActiveDraft({ record: createEventDraft(page), revision: 0 })} disabled={!hasSetup || loadingMore}>Create event</Button>} />
    {!hasSetup && <Notice variant="warning">Add an enabled Event type and a location in School Setup to create events.</Notice>}
    {error && <Notice variant="error">{error}</Notice>}
    <ResponsiveDataTable ariaLabel="Events" rows={rows} getRowKey={row => row.id} emptyContent={<EmptyState icon={<CalendarDays />} title="No events yet" />} columns={[
      { id: 'event', header: 'Event', width: '2fr', render: row => <PersonName as="button" onClick={() => row.kind === 'draft' ? void openDraft(row.id) : open(row.event)}>{row.kind === 'draft' ? row.draft.name || 'Unnamed event' : row.event.name}</PersonName> },
      { id: 'type', header: 'Type', width: '1.25fr', render: row => row.kind === 'draft' ? '—' : row.event.event_type_name },
      { id: 'dates', header: 'Date range', width: '2fr', render: row => row.kind === 'draft' ? '—' : eventDateRange(row.event.starts_on, row.event.through_date) },
      { id: 'status', header: 'Status', width: '1fr', render: row => row.kind === 'draft' ? 'Draft' : row.event.status === 'cancelled' ? 'Cancelled' : 'Scheduled' },
      { id: 'actions', header: 'Actions', width: '1fr', render: row => <Button variant="secondary" onClick={() => row.kind === 'draft' ? void openDraft(row.id) : open(row.event)}>{row.kind === 'draft' ? 'Continue' : 'Open'}</Button> },
    ]} />
    {page.next_offset !== null && <div><Button variant="secondary" disabled={loadingMore} onClick={() => { if (page.next_offset !== null) void loadMore(page.next_offset) }}>{loadingMore ? 'Loading…' : 'Load more'}</Button></div>}
  </div>
}

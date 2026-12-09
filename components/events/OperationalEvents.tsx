'use client'

import { useEffect, useState } from 'react'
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
import { EventParticipants } from './EventParticipants'
import { eventRequest, type EventPage, type SavedEvent } from './event-api'

const tabs: { key: 'details' | 'participants'; label: string }[] = [{ key: 'details', label: 'Details' }, { key: 'participants', label: 'Participants' }]

export function OperationalEvents({ tenant, initialEvent, instructor }: { tenant: string; initialEvent?: string; instructor?: string }) {
  const [page, setPage] = useState<EventPage | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [selected, setSelected] = useState<SavedEvent | null>(null)
  const [creating, setCreating] = useState(false)
  const [tab, setTab] = useState<'details' | 'participants'>('details')
  const [opening, setOpening] = useState(Boolean(initialEvent))

  useEffect(() => {
    const controller = new AbortController()
    eventRequest<EventPage>(tenant, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setPage(result)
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

  function open(event: SavedEvent) { setSelected(event); setTab('details') }
  if (!page || opening) return <div style={{ display: 'grid', gap: spacing.lg }}>
    <PageHeader title="Events" />
    {error ? <><Notice variant="error">{error}</Notice><div><Button variant="secondary" onClick={() => { setError(''); setRetry(n => n + 1) }}>Try again</Button></div></> : <LoadingSkeleton label="Loading events" />}
  </div>

  if (creating) return <EventDetails tenant={tenant} catalogue={page} onClose={() => setCreating(false)} onSaved={event => {
    setError('')
    setPage(null)
    setRetry(n => n + 1)
    setCreating(false)
    open(event)
  }} />

  if (selected) return <div style={{ display: 'grid', gap: spacing.lg }}>
    <PageHeader title={selected.name} onBack={() => setSelected(null)} backLabel="Back to events" />
    <Tabs items={tabs} activeKey={tab} onChange={setTab} ariaLabel="Event sections" />
    {tab === 'details' ? <EventDetails catalogue={page} tenant={tenant} event={selected} instructor={instructor} /> : <EventParticipants key={selected.id} tenant={tenant} eventId={selected.id} />}
  </div>

  const hasSetup = page.event_types.length > 0 && page.locations.some(location => location.rooms.length > 0)
  return <div style={{ display: 'grid', gap: spacing.lg }}>
    <PageHeader title="Events" right={<Button onClick={() => setCreating(true)} disabled={!hasSetup || loadingMore}>Create event</Button>} />
    {!hasSetup && <Notice variant="warning">Add an enabled Event type and a room in School Setup to create events.</Notice>}
    {error && <Notice variant="error">{error}</Notice>}
    <ResponsiveDataTable ariaLabel="Events" rows={page.events} getRowKey={row => row.id} emptyContent={<EmptyState title="No events yet" />} columns={[
      { id: 'event', header: 'Event', width: '2fr', render: row => <PersonName as="button" onClick={() => open(row)}>{row.name}</PersonName> },
      { id: 'type', header: 'Type', width: '1.25fr', render: row => row.event_type_name },
      { id: 'dates', header: 'Date range', width: '1.5fr', render: row => row.starts_on === row.through_date ? row.starts_on : `${row.starts_on} – ${row.through_date}` },
      { id: 'status', header: 'Status', width: '1fr', render: row => row.status === 'cancelled' ? 'Cancelled' : 'Scheduled' },
    ]} />
    {page.next_offset !== null && <div><Button variant="secondary" disabled={loadingMore} onClick={() => { if (page.next_offset !== null) void loadMore(page.next_offset) }}>{loadingMore ? 'Loading…' : 'Load more'}</Button></div>}
  </div>
}
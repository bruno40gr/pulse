'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { DetailField } from '@/components/ui/DetailField'
import { Avatar } from '@/components/ui/Avatar'
import { PersonName } from '@/components/ui/PersonName'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { Notice } from '@/components/ui/Notice'
import { getStaffAvatarUrl } from '@/lib/staff-avatars'
import { spacing } from '@/lib/tokens'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { eventRequest, type Staffing } from './event-api'

export function EventStaffing({ tenant, eventId, instructor, onChange }: { tenant: string; eventId: string; instructor?: string; onChange: (data: Staffing) => void }) {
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
      onChange(result)
      const preselected = result.instructors.find(item => item.id === instructor && !result.assigned.some(person => person.id === item.id))
      setChoices(preselected ? [preselected.id] : [])
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message) })
    return () => controller.abort()
  }, [tenant, eventId, instructor, retry, onChange])
  async function save(action: 'assign' | 'remove', instructorIds: string[]) {
    if (!data || !instructorIds.length || busy) return
    setBusy(true)
    setError('')
    try {
      let current = data
      for (const instructorId of instructorIds) {
        current = await eventRequest<Staffing>(tenant, { eventId, staffing: true, body: { action, instructor_id: instructorId, revision: current.revision } })
        setData(current)
        onChange(current)
        setChoices(selected => selected.filter(id => id !== instructorId))
      }
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  if (!data) return error ? <div><Notice variant="error">{error}</Notice><Button variant="secondary" onClick={() => { setError(''); setRetry(n => n + 1) }}>Try again</Button></div> : <LoadingSkeleton label="Loading event instructor" />
  const minimum = data.event.minimum_staff || 0
  const cancelled = data.event.status === 'cancelled'
  const available = data.instructors.filter(item => !data.assigned.some(person => person.id === item.id))
  return <section aria-label="Event instructors" style={{ display: 'grid', gap: spacing.xl }}>
    <DetailField label="Staffing" value={minimum ? `${data.assigned.length} of ${minimum} assigned` : `${data.assigned.length} assigned`} />
    {data.assigned.map(person => <div key={person.id} style={{ display: 'flex', alignItems: 'center', gap: spacing.md }}>
      <Avatar firstName={person.name.split(' ')[0]} lastName={person.name.split(' ').slice(1).join(' ')} src={getStaffAvatarUrl(tenant, person.name)} />
      <PersonName roleVariant="instructor">{person.name}</PersonName>
      {!cancelled && <Button type="button" variant="ghost" style={{ marginLeft: 'auto' }} aria-label={`Remove ${person.name}`} disabled={busy} onClick={() => void save('remove', [person.id])}>Remove</Button>}
    </div>)}
    {!cancelled && <MultiSelect label="Instructor" ariaLabel="Instructor" value={choices} disabled={busy} onChange={setChoices}
      options={available.map(item => ({ value: item.id, label: item.name }))} />}
    {error && <Notice variant="error">{error}</Notice>}
    {!cancelled && <div><Button type="button" onClick={() => void save('assign', choices)} variant="secondary" disabled={busy || !choices.length}>{busy ? 'Saving…' : 'Save instructor'}</Button></div>}
  </section>
}

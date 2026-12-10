'use client'

import { useEffect, useRef, useState } from 'react'
import { ParticipantPicker } from '@/components/contacts/ParticipantPicker'
import { Button } from '@/components/ui/Button'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Notice } from '@/components/ui/Notice'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { PersonName } from '@/components/ui/PersonName'
import { Select } from '@/components/ui/Select'
import { spacing } from '@/lib/tokens'
import { eventRequest, EventRequestError, participantLabels, studentName, type Candidate, type ParticipantStatus, type Roster } from './event-api'

const stack = { display: 'grid', gap: spacing.lg }
const emptyContact = { firstName: '', lastName: '', email: '', phone: '', birthday: '' }
const statuses = Object.keys(participantLabels) as ParticipantStatus[]

export function EventParticipants({ tenant, eventId }: { tenant: string; eventId: string }) {
  const [roster, setRoster] = useState<Roster | null>(null)
  const [retry, setRetry] = useState(0)
  const [failure, setFailure] = useState<{ text: string; waitlistId?: string } | null>(null)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    eventRequest<Roster>(tenant, { eventId, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setRoster(result)
    }).catch((error: Error) => { if (!controller.signal.aborted) setFailure({ text: error.message }) })
    return () => controller.abort()
  }, [tenant, eventId, retry])

  async function save(studentId: string, status: ParticipantStatus | 'removed') {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setFailure(null)
    try {
      setRoster(await eventRequest<Roster>(tenant, { eventId, body: { student_id: studentId, status } }))
      setPicking(false)
    } catch (error) {
      setFailure({ text: (error as Error).message, waitlistId: status === 'confirmed' && error instanceof EventRequestError && error.code === 'event_full' ? studentId : undefined })
    } finally { saving.current = false; setBusy(false) }
  }

  if (!roster) return failure ? <div style={stack}><Notice variant="error">{failure.text}</Notice><div><Button variant="secondary" onClick={() => { setFailure(null); setRetry(n => n + 1) }}>Try again</Button></div></div> : <LoadingSkeleton label="Loading participants" />
  const confirmed = roster.students.filter(student => student.status === 'confirmed').length
  const full = confirmed >= roster.event.capacity
  const cancelled = roster.event.status === 'cancelled'
  const row = roster.students.find(student => student.student_id === failure?.waitlistId)
  const close = () => { if (!saving.current) { setPicking(false); setFailure(null) } }
  return <div style={stack}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.md }}>
      <p role="status" style={{ margin: 0 }}>{confirmed} of {roster.event.capacity} confirmed · {roster.students.filter(student => student.status === 'waitlisted').length} waitlisted</p>
      <Button disabled={busy || cancelled} onClick={() => { setFailure(null); setPicking(true) }}>Add participant</Button>
    </div>
    <div style={stack}>
      {!picking && failure && <Notice variant="error">{failure.text}{failure.waitlistId && row?.status !== 'waitlisted' && <div><Button variant="secondary" disabled={busy} onClick={() => { if (failure.waitlistId) void save(failure.waitlistId, 'waitlisted') }}>Add to waitlist</Button></div>}</Notice>}
      <ResponsiveDataTable ariaLabel="Participants" minDesktopWidth={0} rows={roster.students} getRowKey={student => student.student_id} emptyContent="No participants yet." columns={[
        { id: 'name', header: 'Participant', width: '1.5fr', render: student => <PersonName>{studentName(student)}</PersonName> },
        { id: 'registration', header: 'Registration', width: '1.5fr', render: student => <Select aria-label={`Registration status for ${studentName(student)}`} value={student.status} disabled={busy || cancelled} onChange={event => void save(student.student_id, event.target.value as ParticipantStatus)}>
          {statuses.map(status => <option key={status} value={status} disabled={status === 'waitlisted' && status !== student.status && (!full || student.status === 'confirmed')}>{participantLabels[status]}</option>)}
        </Select> },
        { id: 'actions', header: '', width: '48px', render: student => !cancelled && !busy && <OverflowMenu label={`Actions for ${studentName(student)}`} items={[
          { label: 'Remove', onSelect: () => void save(student.student_id, 'removed') },
        ]} /> },
      ]} />
    </div>
    {picking && <AddStudent tenant={tenant} eventId={eventId} roster={roster} full={full} busy={busy} failure={failure} onClose={close} onSave={save} />}
  </div>
}

function AddStudent({ tenant, eventId, roster, full, busy, failure, onClose, onSave }: {
  tenant: string; eventId: string; roster: Roster; full: boolean; busy: boolean; failure: { text: string; waitlistId?: string } | null;
  onClose: () => void; onSave: (studentId: string, status: ParticipantStatus) => Promise<void>;
}) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{ query: string; items: Candidate[]; error?: string } | null>(null)
  const [ids, setIds] = useState<string[]>([])
  const [status, setStatus] = useState<ParticipantStatus>(full ? 'waitlisted' : 'confirmed')
  const term = query.trim()
  const searching = term.length >= 2 && term.length <= 100

  useEffect(() => {
    if (!searching) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      eventRequest<{ students: Candidate[] }>(tenant, { eventId, query: term, signal: controller.signal }).then(data => {
        if (!controller.signal.aborted) setResult({ query: term, items: data.students })
      }).catch((error: Error) => { if (!controller.signal.aborted) setResult({ query: term, items: [], error: error.message }) })
    }, 200)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [tenant, eventId, term, searching])

  const current = searching && result?.query === term ? result : null
  const options = (current?.items ?? []).map(student => {
    const status = roster.students.find(row => row.student_id === student.student_id)?.status ?? student.status
    return { id: student.student_id, name: studentName(student), status: status ? participantLabels[status] : undefined, disabled: status === 'confirmed' }
  })
  const chosen = options.find(option => option.id === ids[0] && !option.disabled)
  const canWaitlist = (full && failure?.text !== 'A spot is available') || Boolean(chosen && failure?.waitlistId === chosen.id)
  return <Modal isOpen onClose={onClose} ariaLabel="Add participant" layout="fixed" size="lg">
    <ModalHeader title="Add participant" onClose={onClose} />
    <ModalBody><div style={stack}>
      <ParticipantPicker label="Students" existingOnly serverSearch options={options} selectedIds={ids} onSelectionChange={setIds}
        mode="existing" draft={emptyContact} onModeChange={() => {}} onDraftChange={() => {}} disabled={busy}
        onQueryChange={value => { setIds([]); setQuery(value); if (value.trim() !== term) setResult(null) }}
        searchLabel="Search students" searchPlaceholder="Student name" searchMaxLength={100}
        state={current?.error ? 'error' : searching && !current ? 'loading' : 'ready'} error={current?.error} />
      <Select label="Registration status" value={status} disabled={busy} onChange={event => setStatus(event.target.value as ParticipantStatus)}>
        {statuses.map(item => <option key={item} value={item} disabled={item === 'waitlisted' && !canWaitlist && item !== status}>{participantLabels[item]}</option>)}
      </Select>
      {failure && <Notice variant="error">{failure.text}</Notice>}
    </div></ModalBody>
    <ModalFooter><Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
      {chosen && failure?.waitlistId === chosen.id && status === 'confirmed'
        ? <Button disabled={busy} onClick={() => void onSave(chosen.id, 'waitlisted')}>Add to waitlist</Button>
        : <Button disabled={!chosen || busy} onClick={() => { if (chosen) void onSave(chosen.id, status) }}>{busy ? 'Saving…' : status === 'waitlisted' ? 'Add to waitlist' : status === 'confirmed' ? 'Enroll student' : 'Save participant'}</Button>}
    </ModalFooter>
  </Modal>
}
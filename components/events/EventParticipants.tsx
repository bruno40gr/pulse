'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ParticipantPicker, type NewParticipant, type ParticipantOption } from '@/components/contacts/ParticipantPicker'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Notice } from '@/components/ui/Notice'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { PersonName } from '@/components/ui/PersonName'
import { Select } from '@/components/ui/Select'
import { spacing } from '@/lib/tokens'
import { eventRequest, EventRequestError, participantLabels, studentName, type Candidate, type ParticipantStatus, type Roster } from './event-api'
import { EventParticipantSections } from './EventParticipantSections'

const stack = { display: 'grid', gap: spacing.lg }
const emptyContact = { firstName: '', lastName: '', email: '', phone: '', birthday: '' }
const statuses: ParticipantStatus[] = ['interested', 'confirmed', 'awaiting_approval', 'awaiting_payment', 'waitlisted', 'cancelled']

export function EventParticipants({ tenant, eventId }: { tenant: string; eventId: string }) {
  const router = useRouter()
  const [message, setMessage] = useState<string | null>(null)
  const [messageStatus, setMessageStatus] = useState('')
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

  async function save(studentId: string, status?: ParticipantStatus | 'removed', changes: { session_id?: string | null; attended?: boolean } = {}) {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setFailure(null)
    try {
      setRoster(await eventRequest<Roster>(tenant, { eventId, body: { student_id: studentId, ...(status ? { status } : {}), ...changes } }))
      setPicking(false)
    } catch (error) {
      setFailure({ text: (error as Error).message, waitlistId: status === 'confirmed' && error instanceof EventRequestError && error.code === 'event_full' ? studentId : undefined })
    } finally { saving.current = false; setBusy(false) }
  }

  async function saveMessage() {
    if (saving.current || !roster) return
    saving.current = true
    setBusy(true)
    setMessageStatus('')
    try {
      const next = await eventRequest<Roster>(tenant, { eventId, body: { action: 'message', message: message ?? roster.message ?? '', revision: roster.message_revision ?? 0 } })
      setRoster(next)
      setMessage(next.message ?? '')
      setMessageStatus('Message draft saved.')
    } catch (error) { setMessageStatus((error as Error).message) }
    finally { saving.current = false; setBusy(false) }
  }

  if (!roster) return failure ? <div style={stack}><Notice variant="error">{failure.text}</Notice><div><Button variant="secondary" onClick={() => { setFailure(null); setRetry(n => n + 1) }}>Try again</Button></div></div> : <LoadingSkeleton label="Loading participants" />
  const confirmed = roster.students.filter(student => student.status === 'confirmed').length
  const full = roster.sessions?.length ? roster.sessions.some(session => session.confirmed >= session.capacity) : confirmed >= roster.event.capacity
  const cancelled = roster.event.status === 'cancelled'
  const row = roster.students.find(student => student.student_id === failure?.waitlistId)
  const close = () => { if (!saving.current) { setPicking(false); setFailure(null) } }
  return <div style={stack}>
    <EventParticipantSections counts={[
      ['Confirmed', confirmed], ['Needs action', roster.students.filter(student => ['awaiting_approval', 'awaiting_payment'].includes(student.status)).length],
      ['Waitlisted', roster.students.filter(student => student.status === 'waitlisted').length],
    ]} registerAction={<Button disabled={busy || cancelled} onClick={() => { setFailure(null); setPicking(true) }}>Register participant</Button>}
      message={message ?? roster.message ?? ''} onMessageChange={value => { setMessage(value); setMessageStatus('') }} onSaveMessage={() => void saveMessage()}
      disabled={busy || cancelled} messageStatus={messageStatus ? <p role="status" style={{ margin: 0 }}>{messageStatus}</p> : undefined}>
    <div style={stack}>
      {!picking && failure && <Notice variant="error">{failure.text}{failure.waitlistId && row?.status !== 'waitlisted' && <div><Button variant="secondary" disabled={busy} onClick={() => { if (failure.waitlistId) void save(failure.waitlistId, 'waitlisted') }}>Add to waitlist</Button></div>}</Notice>}
      <ResponsiveDataTable ariaLabel="Participants" minDesktopWidth={680} rows={roster.students} getRowKey={student => student.student_id} emptyContent="No participants yet." columns={[
        { id: 'name', header: 'Participant', width: '1.5fr', render: student => student.person_id
          ? <PersonName as="button" onClick={() => router.push(`/dashboard/contacts?tenant=${encodeURIComponent(tenant)}&contact=${encodeURIComponent(student.person_id ?? '')}`)}>{studentName(student)}</PersonName>
          : <PersonName>{studentName(student)}</PersonName> },
        { id: 'activity', header: 'Session', width: '1.2fr', render: student => <Select aria-label={`Session for ${studentName(student)}`} value={student.session_id ?? ''} disabled={busy || cancelled} onChange={event => void save(student.student_id, undefined, { session_id: event.target.value || null })}>
          <option value="">Whole event</option>{roster.sessions?.map(session => <option key={session.id} value={session.id}>{session.name}</option>)}
        </Select> },
        { id: 'registration', header: 'Registration', width: '1.5fr', render: student => <Select aria-label={`Registration status for ${studentName(student)}`} value={student.status === 'prospect' ? 'interested' : student.status} disabled={busy || cancelled} onChange={event => void save(student.student_id, event.target.value as ParticipantStatus)}>
          {statuses.map(status => <option key={status} value={status} disabled={status === 'waitlisted' && status !== student.status && (student.status === 'confirmed' || !(roster.sessions?.length ? roster.sessions.some(session => (!student.session_id || student.session_id === session.id) && session.confirmed >= session.capacity) : full))}>{participantLabels[status]}</option>)}
        </Select> },
        { id: 'attendance', header: 'Check-in', width: '1fr', render: student => <Checkbox label="Attended" aria-label={`Attended: ${studentName(student)}`} checked={student.attended ?? false} disabled={busy || cancelled || student.status !== 'confirmed'} onChange={event => void save(student.student_id, undefined, { attended: event.target.checked })} /> },
        { id: 'actions', header: '', width: '48px', render: student => !cancelled && !busy && <OverflowMenu label={`Actions for ${studentName(student)}`} items={[
          { label: 'Remove', onSelect: () => void save(student.student_id, 'removed') },
        ]} /> },
      ]} />
    </div>
    </EventParticipantSections>
    {picking && <AddStudent tenant={tenant} eventId={eventId} roster={roster} full={full} busy={busy} failure={failure} onClose={close} onSave={save} />}
  </div>
}

function AddStudent({ tenant, eventId, roster, full, busy, failure, onClose, onSave }: {
  tenant: string; eventId: string; roster: Roster; full: boolean; busy: boolean; failure: { text: string; waitlistId?: string } | null;
  onClose: () => void; onSave: (studentId: string, status: ParticipantStatus, changes?: { session_id?: string | null }) => Promise<void>;
}) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{ query: string; items: Candidate[]; error?: string } | null>(null)
  const [ids, setIds] = useState<string[]>([])
  const [status, setStatus] = useState<ParticipantStatus>(full ? 'waitlisted' : 'confirmed')
  const [sessionId, setSessionId] = useState('')
  const [mode, setMode] = useState<'existing' | 'new'>('existing')
  const [draft, setDraft] = useState<NewParticipant>(emptyContact)
  const [contactIsStudent, setContactIsStudent] = useState(true)
  const [studentIds, setStudentIds] = useState<string[]>([])
  const [studentMode, setStudentMode] = useState<'existing' | 'new'>('existing')
  const [studentDraft, setStudentDraft] = useState<NewParticipant>(emptyContact)
  const [contactIds, setContactIds] = useState<string[]>([])
  const [contactQuery, setContactQuery] = useState('')
  const [contacts, setContacts] = useState<{ query: string; items: ParticipantOption[]; error?: string } | null>(null)
  const [createdContacts, setCreatedContacts] = useState<ParticipantOption[]>([])
  const [created, setCreated] = useState<Candidate[]>([])
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)
  const [createError, setCreateError] = useState('')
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
  const contactTerm = contactQuery.trim()
  useEffect(() => {
    if (contactIsStudent || contactTerm.length < 2) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ tenant, q: contactTerm })
        const response = await fetch(`/api/contacts/search?${params}`, { signal: controller.signal })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Contacts could not be searched.')
        if (!controller.signal.aborted) setContacts({ query: contactTerm, items: data.contacts.map((person: { id: string; first_name: string; last_name: string }) => ({ id: person.id, name: [person.first_name, person.last_name].filter(Boolean).join(' ') })) })
      } catch (error) {
        if (!controller.signal.aborted) setContacts({ query: contactTerm, items: [], error: (error as Error).message })
      }
    }, 200)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [tenant, contactTerm, contactIsStudent])
  const currentContacts = contactTerm.length >= 2 && contacts?.query === contactTerm ? contacts : null
  async function create(forStudent = false) {
    if (creatingRef.current || busy) return
    creatingRef.current = true
    setCreating(true)
    setCreateError('')
    const personDraft = forStudent ? studentDraft : draft
    const asStudent = forStudent || contactIsStudent
    try {
      const response = await fetch('/api/contacts/person', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant_id: tenant, first_name: personDraft.firstName, last_name: personDraft.lastName, email: personDraft.email, phone: personDraft.phone, date_of_birth: personDraft.birthday, as_student: asStudent }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data?.person?.id || (asStudent && !data?.student?.id)) throw new Error(data?.error || 'Could not add that contact.')
      if (!asStudent) {
        setCreatedContacts(previous => [...previous, { id: data.person.id, name: data.person.name }])
        setContactIds([data.person.id]); setMode('existing')
        return
      }
      const student: Candidate = { student_id: data.student.id, first_name: personDraft.firstName.trim(), last_name: personDraft.lastName.trim(), status: null, enrolled: false }
      setCreated(previous => [...previous, student])
      if (forStudent) { setStudentIds([student.student_id]); setStudentMode('existing') }
      else { setIds([student.student_id]); setMode('existing') }
    } catch (error) { setCreateError((error as Error).message) }
    finally { creatingRef.current = false; setCreating(false) }
  }
  const options = [...new Map([...created, ...(current?.items ?? [])].map(student => [student.student_id, student])).values()].map(student => {
    const status = roster.students.find(row => row.student_id === student.student_id)?.status ?? student.status
    return { id: student.student_id, name: studentName(student), status: status ? participantLabels[status] : undefined, disabled: status === 'confirmed' }
  })
  const activeIds = contactIsStudent ? ids : studentIds
  const activeMode = contactIsStudent ? mode : studentMode
  const chosen = options.find(option => option.id === activeIds[0] && !option.disabled)
  const selectedFull = roster.sessions?.length ? roster.sessions.some(session => (!sessionId || session.id === sessionId) && session.confirmed >= session.capacity) : full
  const canWaitlist = (selectedFull && failure?.text !== 'A spot is available') || Boolean(chosen && failure?.waitlistId === chosen.id)
  const close = () => { if (!creatingRef.current) onClose() }
  return <Modal isOpen onClose={close} ariaLabel="Add participant" layout="fixed" size="lg">
    <ModalHeader title="Add participant" onClose={close} />
    <ModalBody><div style={{ ...stack, paddingBottom: spacing.xl }}>
      <ParticipantPicker label={contactIsStudent ? 'Students' : 'Contacts'} serverSearch
        options={contactIsStudent ? options : [...new Map([...createdContacts, ...(currentContacts?.items ?? [])].map(person => [person.id, person])).values()]}
        selectedIds={contactIsStudent ? ids : contactIds} onSelectionChange={contactIsStudent ? setIds : setContactIds}
        mode={mode} draft={draft} onModeChange={next => { setMode(next); setCreateError('') }} onDraftChange={setDraft} disabled={busy || creating}
        onCreate={() => void create()} creating={creating} error={createError || (contactIsStudent ? current?.error : currentContacts?.error)}
        newPersonHeading={contactIsStudent ? 'Add student' : 'Contact details'}
        contactIsStudent={contactIsStudent} onContactIsStudentChange={setContactIsStudent}
        studentPicker={<ParticipantPicker label="Students to enroll" serverSearch options={options} selectedIds={studentIds} onSelectionChange={setStudentIds}
          mode={studentMode} onModeChange={next => { setStudentMode(next); setCreateError('') }} draft={studentDraft} onDraftChange={setStudentDraft}
          onCreate={() => void create(true)} creating={creating} disabled={busy || creating} newPersonHeading="Add student"
          onQueryChange={value => { setQuery(value); setResult(null) }} searchLabel="Search students" searchPlaceholder="Student name" searchMaxLength={100}
          state={current?.error ? 'error' : searching && !current ? 'loading' : 'ready'} />}
        onQueryChange={value => { if (contactIsStudent) { setQuery(value); if (value.trim() !== term) setResult(null) } else setContactQuery(value) }}
        searchLabel={contactIsStudent ? 'Search students' : 'Search contacts'} searchPlaceholder={contactIsStudent ? 'Student name' : 'Name, email or phone'} searchMaxLength={100}
        state={contactIsStudent ? current?.error ? 'error' : searching && !current ? 'loading' : 'ready'
          : currentContacts?.error ? 'error' : contactTerm.length >= 2 && !currentContacts ? 'loading' : 'ready'} />
      <Select label="Session" value={sessionId} disabled={busy || creating} onChange={event => {
        const next = event.target.value
        setSessionId(next)
        const unavailable = roster.sessions?.some(session => (!next || session.id === next) && session.confirmed >= session.capacity)
        if (status === 'waitlisted' || status === 'confirmed') setStatus(unavailable ? 'waitlisted' : 'confirmed')
      }}>
        <option value="">Whole event</option>{roster.sessions?.map(session => <option key={session.id} value={session.id}>{session.name}</option>)}
      </Select>
      <Select label="Registration status" value={status} disabled={busy || creating} onChange={event => setStatus(event.target.value as ParticipantStatus)}>
        {statuses.map(item => <option key={item} value={item} disabled={item === 'waitlisted' && !canWaitlist && item !== status}>{participantLabels[item]}</option>)}
      </Select>
      {failure && <Notice variant="error">{failure.text}</Notice>}
    </div></ModalBody>
    <ModalFooter><Button variant="secondary" disabled={busy || creating} onClick={close}>Cancel</Button>
      {chosen && failure?.waitlistId === chosen.id && status === 'confirmed'
        ? <Button disabled={busy || creating || activeMode !== 'existing'} onClick={() => void onSave(chosen.id, 'waitlisted', { session_id: sessionId || null })}>Add to waitlist</Button>
        : <Button disabled={!chosen || busy || creating || activeMode !== 'existing'} onClick={() => { if (chosen) void onSave(chosen.id, status, { session_id: sessionId || null }) }}>{busy ? 'Saving…' : status === 'waitlisted' ? 'Add to waitlist' : status === 'confirmed' ? 'Enroll student' : 'Save participant'}</Button>}
    </ModalFooter>
  </Modal>
}
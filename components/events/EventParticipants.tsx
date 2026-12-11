'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ParticipantPicker, type NewParticipant, type ParticipantOption } from '@/components/contacts/ParticipantPicker'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Notice } from '@/components/ui/Notice'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { PersonName } from '@/components/ui/PersonName'
import { Select } from '@/components/ui/Select'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import BandCommunications, { type CommunicationComposeRequest } from '@/components/bands/BandCommunications'
import { EventSessionSeats } from './EventSessionSeats'
import { EventAttendance } from './EventAttendance'
import { birthdayAge } from '@/lib/lead-birthday'
import { formatPhoneNumber } from '@/lib/phone'
import { spacing } from '@/lib/tokens'
import { eventTableWidths as widths } from '@/lib/events/event-table-layout'
import { eventRequest, participantLabels, studentName, type Candidate, type ParticipantStatus, type Roster } from './event-api'

const stack = { display: 'grid', gap: spacing.lg }
const emptyContact = { firstName: '', lastName: '', email: '', phone: '', birthday: '' }
export type ParticipantView = 'participants' | 'prospects' | 'attendance' | 'communications'

export function EventParticipants({ tenant, eventId, view = 'participants', onComposeChange, onViewChange }: { tenant: string; eventId: string; view?: ParticipantView; onComposeChange?: (active: boolean) => void; onViewChange?: (view: ParticipantView) => void }) {
  const router = useRouter()
  const [roster, setRoster] = useState<Roster | null>(null)
  const [retry, setRetry] = useState(0)
  const [failure, setFailure] = useState<{ text: string } | null>(null)
  const [picking, setPicking] = useState<{ sessionId: string | null; prospect: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [communicationSession, setCommunicationSession] = useState('')
  const [communicationGroup, setCommunicationGroup] = useState('all')
  const [composing, setComposing] = useState(false)
  const [composeRequest, setComposeRequest] = useState<CommunicationComposeRequest>()
  const messageSequence = useRef(0)
  const saving = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    eventRequest<Roster>(tenant, { eventId, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setRoster(result)
    }).catch((error: Error) => { if (!controller.signal.aborted) setFailure({ text: error.message }) })
    return () => controller.abort()
  }, [tenant, eventId, retry])

  async function save(studentId: string, status?: ParticipantStatus | 'removed', changes: { session_id?: string | null; attended?: boolean; action?: 'attendance'; date?: string; attendanceStatus?: 'Present' | 'No-show' } = {}) {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setFailure(null)
    try {
      const body = changes.action === 'attendance'
        ? { action: 'attendance', student_id: studentId, session_id: changes.session_id, date: changes.date, status: changes.attendanceStatus }
        : { student_id: studentId, ...(status ? { status } : {}), ...changes }
      setRoster(await eventRequest<Roster>(tenant, { eventId, body }))
      setPicking(null)
    } catch (error) {
      setFailure({ text: (error as Error).message })
    } finally { saving.current = false; setBusy(false) }
  }

  if (!roster) return failure ? <div style={stack}><Notice variant="error">{failure.text}</Notice><div><Button variant="secondary" onClick={() => { setFailure(null); setRetry(n => n + 1) }}>Try again</Button></div></div> : <LoadingSkeleton label="Loading participants" />
  const confirmed = roster.students.filter(student => student.status === 'confirmed').length
  const full = roster.sessions?.length ? roster.sessions.some(session => session.confirmed >= session.capacity) : confirmed >= roster.event.capacity
  const cancelled = roster.event.status === 'cancelled'
  const close = () => { if (!saving.current) { setPicking(null); setFailure(null) } }
  const sessions = roster.sessions?.length ? roster.sessions : [{ id: '', name: roster.event.name, capacity: roster.event.capacity, confirmed }]
  const openPerson = (id: string) => {
    const person = roster.students.find(student => student.student_id === id)
    if (person?.person_id) router.push(`/dashboard/contacts?tenant=${encodeURIComponent(tenant)}&contact=${encodeURIComponent(person.person_id)}`)
  }
  const messagePerson = (id: string, channel: 'sms' | 'email') => {
    const person = roster.students.find(student => student.student_id === id)
    if (!person?.person_id || !onViewChange) return
    setCommunicationSession('')
    setCommunicationGroup('all')
    setComposeRequest({ key: ++messageSequence.current, contactIds: [person.person_id], channel })
    onViewChange('communications')
  }
  const people = roster.students.map(student => ({ id: student.student_id, name: studentName(student), status: student.status,
    sessionId: student.session_id ?? null, waitlistedAt: student.waitlisted_at,
    email: student.email, phone: student.phone, dateOfBirth: student.date_of_birth, enrollments: student.enrollments }))
  const prospects = roster.students.filter(student => ['prospect', 'interested', 'awaiting_approval', 'awaiting_payment', 'cancelled'].includes(student.status))
  return <div style={stack}>
    {!picking && failure && <Notice variant="error">{failure.text}</Notice>}
    {view === 'participants' && <EventSessionSeats sessions={sessions} people={people} disabled={busy || cancelled}
      onAdd={sessionId => { setFailure(null); setPicking({ sessionId: sessionId || null, prospect: false }) }}
      onRemove={id => void save(id, 'removed')} onOpen={openPerson} onEnroll={id => void save(id, 'confirmed')} onMessage={onViewChange ? messagePerson : undefined} />}
    {view === 'prospects' && <DenseSectionPanel unframed title="Prospect students" headingLevel="h2" headerAlignment="center" actions={<Button disabled={busy || cancelled}
      onClick={() => { setFailure(null); setPicking({ sessionId: null, prospect: true }) }}>Add prospect</Button>}>
      <ResponsiveDataTable style={{ fontVariantNumeric: 'tabular-nums' }} rowAlignment="center" ariaLabel="Prospects" minDesktopWidth={960} rows={prospects} getRowKey={student => student.student_id} emptyContent="No prospects." columns={[
        { id: 'seat', header: '', width: widths.seat, render: () => null },
        { id: 'name', header: 'Name', width: widths.person, render: student => <PersonName as="button" onClick={() => openPerson(student.student_id)}>{studentName(student)}</PersonName> },
        { id: 'status', header: 'Status', width: widths.status, render: student => <Badge size="sm" variant={student.status === 'cancelled' ? 'inactive' : student.status === 'awaiting_approval' || student.status === 'awaiting_payment' ? 'warning' : 'info'}>{participantLabels[student.status]}</Badge> },
        { id: 'age', header: 'Age', width: widths.age, render: student => student.date_of_birth ? birthdayAge(student.date_of_birth) : null },
        { id: 'email', header: 'Email', width: widths.email, render: student => student.email },
        { id: 'phone', header: 'Phone', width: widths.phone, render: student => student.phone ? formatPhoneNumber(student.phone) : null },
        { id: 'enroll', header: '', width: widths.enroll, render: student => student.status !== 'cancelled' && <Button size="sm" variant="secondary" disabled={busy || cancelled}
          onClick={() => void save(student.student_id, 'confirmed')}>{(roster.sessions?.length ? roster.sessions.some(session => (!student.session_id || session.id === student.session_id) && session.confirmed >= session.capacity) : full) ? 'Join waitlist' : 'Enroll'}</Button> },
        { id: 'actions', header: '', width: widths.actions, render: student => !busy && !cancelled && <OverflowMenu label={`Actions for ${studentName(student)}`} items={[
          ...(student.person_id && onViewChange ? [
            { label: 'Send SMS', onSelect: () => messagePerson(student.student_id, 'sms') },
            { label: 'Send email', onSelect: () => messagePerson(student.student_id, 'email') },
          ] : []),
          { label: 'Remove', onSelect: () => void save(student.student_id, 'removed') },
        ]} /> },
      ]} />
    </DenseSectionPanel>}
    {view === 'attendance' && <EventAttendance roster={roster} disabled={busy || cancelled} onOpen={openPerson}
      onSave={record => void save(record.student_id, undefined, { action: 'attendance', session_id: record.session_id, date: record.date, attendanceStatus: record.status })} />}
    {view === 'communications' && <>
      {!composing && <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm }}>
      <Select aria-label="Session" controlSize="toolbar" fullWidth={false} value={communicationSession} onChange={event => setCommunicationSession(event.target.value)}>
        <option value="">Whole event</option>{sessions.map(session => <option key={session.id} value={session.id}>{session.name}</option>)}
      </Select>
      <Select aria-label="Recipients" controlSize="toolbar" fullWidth={false} value={communicationGroup} onChange={event => setCommunicationGroup(event.target.value)}>
        <option value="all">All participants and prospects</option><option value="confirmed">Confirmed participants</option>
        <option value="waitlisted">Waitlist</option><option value="prospects">Prospects</option>
      </Select>
      </div>}
      <BandCommunications key={`${communicationSession}:${communicationGroup}`} bandName={roster.event.name} tenantId={tenant} audience="event" inlineComposer
        composeRequest={composeRequest}
        onComposeChange={active => { if (active) setComposeRequest(undefined); setComposing(active); onComposeChange?.(active) }}
        members={roster.students.filter(student => student.status !== 'cancelled' && student.person_id
          && (!communicationSession || !student.session_id || student.session_id === communicationSession)
          && (communicationGroup === 'all' || (communicationGroup === 'prospects'
            ? ['interested', 'prospect', 'awaiting_approval', 'awaiting_payment'].includes(student.status) : student.status === communicationGroup)))
          .map(student => ({ person_id: student.person_id ?? '', name: studentName(student) }))} />
    </>}
    {picking && <AddStudent tenant={tenant} eventId={eventId} roster={roster} full={full} busy={busy} failure={failure}
      initialSessionId={picking.sessionId} prospect={picking.prospect} onClose={close} onSave={save} />}
  </div>
}

function AddStudent({ tenant, eventId, roster, full, busy, failure, initialSessionId, prospect, onClose, onSave }: {
  initialSessionId: string | null; prospect: boolean;
  tenant: string; eventId: string; roster: Roster; full: boolean; busy: boolean; failure: { text: string } | null;
  onClose: () => void; onSave: (studentId: string, status: ParticipantStatus, changes?: { session_id?: string | null }) => Promise<void>;
}) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{ query: string; items: Candidate[]; error?: string } | null>(null)
  const [ids, setIds] = useState<string[]>([])
  const status: ParticipantStatus = prospect ? 'interested' : 'confirmed'
  const [sessionId, setSessionId] = useState(initialSessionId ?? '')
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
      {prospect && <Select label="Session" value={sessionId} disabled={busy || creating} onChange={event => setSessionId(event.target.value)}>
        <option value="">Whole event</option>{roster.sessions?.map(session => <option key={session.id} value={session.id}>{session.name}</option>)}
      </Select>}
      {failure && <Notice variant="error">{failure.text}</Notice>}
    </div></ModalBody>
    <ModalFooter><Button variant="secondary" disabled={busy || creating} onClick={close}>Cancel</Button>
      <Button disabled={!chosen || busy || creating || activeMode !== 'existing'} onClick={() => { if (chosen) void onSave(chosen.id, status, { session_id: sessionId || null }) }}>{busy ? 'Saving…' : prospect ? 'Add prospect' : selectedFull ? 'Add to waitlist' : 'Enroll'}</Button>
    </ModalFooter>
  </Modal>
}
'use client'

import { useState } from 'react'
import { ParticipantPicker, type NewParticipant, type ParticipantOption } from '@/components/contacts/ParticipantPicker'
import { getActiveTenantId } from '@/lib/tenant'

const blankPerson: NewParticipant = { firstName: '', lastName: '', email: '', phone: '', birthday: '' }

/** Production adapter; events reuse the picker without inheriting this API. */
export function BandStudentPicker({ options, selectedIds, onSelectionChange, onCreated, state, error, disabled, onBusyChange }: {
  options: ParticipantOption[]
  selectedIds: string[]
  onSelectionChange: (ids: string[]) => void
  onCreated: (person: ParticipantOption) => void
  state: 'loading' | 'ready' | 'error'
  error?: string
  disabled?: boolean
  onBusyChange?: (busy: boolean) => void
}) {
  const [mode, setMode] = useState<'existing' | 'new'>('existing')
  const [draft, setDraft] = useState<NewParticipant>(blankPerson)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  // A parent usually enrols a child, so the person entered can be the contact while
  // someone else is the student who joins the band. On by default: the common path is
  // unchanged, and the band member is still the person you typed.
  const [contactIsStudent, setContactIsStudent] = useState(true)
  const [selfIds, setSelfIds] = useState<string[]>([])
  const [contact, setContact] = useState<ParticipantOption | null>(null)
  const [studentIds, setStudentIds] = useState<string[]>([])
  const [studentMode, setStudentMode] = useState<'existing' | 'new'>('existing')
  const [studentDraft, setStudentDraft] = useState<NewParticipant>(blankPerson)
  const [creatingStudent, setCreatingStudent] = useState(false)
  const [studentError, setStudentError] = useState('')

  const postPerson = async (person: NewParticipant, failure: string, asStudent = true) => {
    const response = await fetch('/api/contacts/person', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenant_id: getActiveTenantId(), first_name: person.firstName, last_name: person.lastName, email: person.email, phone: person.phone, date_of_birth: person.birthday, as_student: asStudent }),
    })
    const data = await response.json().catch(() => null)
    if (!response.ok || !data?.person?.id) throw new Error(data?.error || failure)
    return { id: data.person.id, name: data.person.name, relationship: 'Student', searchText: `${person.email} ${person.phone}` } as ParticipantOption
  }

  const create = async () => {
    setCreating(true); onBusyChange?.(true); setCreateError('')
    try {
      const person = await postPerson(draft, 'Could not add that contact.', contactIsStudent)
      setMode('existing')
      if (contactIsStudent) { onCreated(person); return }
      setContact(person)
    } catch (cause) { setCreateError(cause instanceof Error ? cause.message : 'Could not add that contact.') }
    finally { setCreating(false); onBusyChange?.(false) }
  }

  const createStudent = async () => {
    setCreatingStudent(true); onBusyChange?.(true); setStudentError('')
    try {
      const person = await postPerson(studentDraft, 'Could not add that student.')
      setStudentMode('existing')
      setStudentIds(previous => [...previous, person.id])
      onCreated(person)
    } catch (cause) { setStudentError(cause instanceof Error ? cause.message : 'Could not add that student.') }
    finally { setCreatingStudent(false); onBusyChange?.(false) }
  }

  const busy = creating || creatingStudent || Boolean(disabled)
  return <>
    <ParticipantPicker options={options}
      // On: the picked people join the band. Off: the picker chooses the contact, and the
      // students chosen further down are who join.
      selectedIds={contactIsStudent ? selectedIds : contact ? [contact.id] : []}
      onSelectionChange={ids => {
        if (contactIsStudent) { onSelectionChange(ids); return }
        const chosenId = ids[ids.length - 1]
        setContact(chosenId ? options.find(option => option.id === chosenId) || { id: chosenId, name: 'Selected contact', relationship: 'Account holder' } : null)
      }}
      multiple
      mode={mode} onModeChange={next => { setMode(next); setCreateError('') }} draft={draft} onDraftChange={setDraft}
      onCreate={() => void create()} creating={creating} disabled={busy} state={state} error={createError || error} label="Band candidates"
      newPersonHeading={contactIsStudent ? 'Add student' : 'Contact details'}
      contactIsStudent={contactIsStudent}
      // Nobody to classify yet: the switch only appears once a person is chosen.
      onContactIsStudentChange={!selectedIds.length ? undefined : self => {
        if (contactIsStudent) { setSelfIds(selectedIds); setContact(options.find(option => option.id === selectedIds[0]) ?? contact) }
        setContactIsStudent(self)
        setStudentError('')
        onSelectionChange(self ? selfIds : studentIds)
      }}
      studentPicker={<div>
      {contact && <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>Contact: <strong>{contact.name}</strong> · add the student who joins the band</p>}
      <ParticipantPicker options={options} selectedIds={studentIds}
        onSelectionChange={ids => { setStudentIds(ids); onSelectionChange(ids) }}
        multiple mode={studentMode} onModeChange={next => { setStudentMode(next); setStudentError('') }}
        draft={studentDraft} onDraftChange={setStudentDraft} onCreate={() => void createStudent()} creating={creatingStudent}
        disabled={busy} state={state} error={studentError} label="Students" newPersonHeading="Add student" />
      </div>} />
  </>
}

'use client'

import { useState } from 'react'
import { NotesSection, SectionTitle, Select } from '@/components/academy/ui'
import type { FamilyPreviewData, PreviewAccount } from '@/lib/academy/academy-family-preview'
import { previewStudentName, type PreviewNote } from '@/lib/academy/academy-student-preview'
import type { NoteAttachment } from '@/lib/academy/note-links'
import { colors } from '@/lib/academy/tokens'
import { SectionHeader } from './SectionHeader'

export function ParentNotes({ operational, readOnly, data, account, notes, drafts, onDraft, onSave }: { operational?: boolean; readOnly?: boolean; data: FamilyPreviewData; account: PreviewAccount; notes: Record<string, PreviewNote[]>; drafts: Record<string, string>; onDraft: (studentId: string, text: string) => void; onSave: (studentId: string, text: string, id?: string, links?: NoteAttachment[]) => boolean | Promise<boolean> }) {
  const [selected, setSelected] = useState(data.students[0]?.id || '')
  const [error, setError] = useState('')
  const student = data.students.find(person => person.id === selected) || data.students[0]
  if (!student) return null
  return <>
    <SectionHeader actions={<Select label="Student" value={student.id} onChange={event => { setSelected(event.target.value); setError('') }}>{data.students.map(person => <option key={person.id} value={person.id}>{previewStudentName(person)}</option>)}</Select>}><SectionTitle as="h2" variant="card">Notes</SectionTitle></SectionHeader>
    <p>Notes shared with your family and the academy. Only you can edit notes you wrote.</p>
    <NotesSection key={student.id} title={`${previewStudentName(student)} · Shared notes`} panel attachmentsEnabled avatarInitial={account.holderName[0]} avatarBg={colors.tealDark} cardBg={colors.surface} notes={(operational ? student.notes : [...(notes[student.id + ':notes'] || []).filter(note => note.audience === 'family'), ...student.notes]).map(note => ({ ...note, editable: !readOnly && note.actor_id === account.holderId }))} draft={drafts[student.id] || ''} onDraftChange={text => onDraft(student.id, text)} onSave={readOnly ? undefined : async (text, _mentions, links) => { const saved = await onSave(student.id, text, undefined, links); setError(saved ? '' : 'Unable to save this note. Your draft is retained.'); return saved }} onEdit={(entry, text) => onSave(student.id, text, entry.id)} addLabel="Add note" renderToolbar={readOnly ? () => null : undefined} />
    {error && <p role="alert">{error}</p>}
  </>
}
'use client'

import { useEffect, useState } from 'react'
import { ParentPortal } from '@/components/parent-portal/ParentPortal'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { portalRecords, type FamilyRecords } from '@/lib/academy/parent-portal-records'
import type { PreviewNote } from '@/lib/academy/academy-student-preview'
import { CURRICULUM_LINK, type NoteAttachment } from '@/lib/note-links'

const holder = { id: 'review-holder', firstName: 'Alex', lastName: 'Adams', email: null, phone: null, birthday: null }
const seed: FamilyRecords = {
  familyOnly: true, emailSession: true, holderName: 'Alex Adams', accountId: 'review-family', today: '2027-01-01', holder,
  students: [
    { id: 'review-student-1', firstName: 'Emma', lastName: 'Adams', email: null, phone: null, birthday: null, self: false, notes: [
      { id: 'review-note-1', text: 'Great work keeping a steady pulse today! Practice the first four exercises slowly before our next lesson.', timestamp: '2027-01-01T16:00:00Z', actor_name: 'Ms. Taylor', actor_id: 'review-teacher', audience: 'family', program: 'Piano', read_at: null, links: [CURRICULUM_LINK] },
      { id: 'review-note-2', text: 'We worked on the left-hand pattern and played it hands together for the first time.', timestamp: '2026-12-28T16:00:00Z', actor_name: 'Ms. Taylor', actor_id: 'review-teacher', audience: 'family', program: 'Piano', read_at: '2026-12-28T20:00:00Z' },
    ] },
    { id: 'review-student-2', firstName: 'Noah', lastName: 'Adams', email: null, phone: null, birthday: null, self: false, notes: [
      { id: 'review-note-3', text: 'Excellent rehearsal with the band! Keep practicing the transitions between sections.', timestamp: '2026-12-30T18:00:00Z', actor_name: 'Mr. Jordan', actor_id: 'review-band-teacher', audience: 'family', program: 'Band', read_at: null },
    ] },
  ], subscriptions: [], lessons: [], credits: [], billingComplete: true, invoices: [],
}

export function NotesReview() {
  const [records, setRecords] = useState(seed)
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    // The real portal reads the browser URL on its first render.
    const url = new URL(window.location.href)
    if (!url.searchParams.has('portal')) {
      url.searchParams.set('portal', 'notes')
      window.history.replaceState(window.history.state, '', url)
    }
    setMounted(true)
  }, [])
  if (!mounted) return <LoadingSkeleton label="Loading Parent Portal" variant="cards" />
  function saveNote(studentId: string, text: string, id?: string, links: NoteAttachment[] = [], replyTo?: string) {
    const student = records.students.find(row => row.id === studentId)
    if (!student || (id && !student.notes.some(note => note.id === id && note.actor_id === holder.id)) || (replyTo && !student.notes.some(note => note.id === replyTo && !note.reply_to))) return false
    const now = new Date().toISOString()
    const note: PreviewNote = { id: crypto.randomUUID(), text, timestamp: now, actor_name: 'Alex Adams', actor_id: holder.id, audience: 'family', from_family: true, links, ...(replyTo ? { reply_to: replyTo } : {}) }
    setRecords(current => ({ ...current, students: current.students.map(row => row.id !== studentId ? row : { ...row, notes: id ? row.notes.map(existing => existing.id === id ? { ...existing, text, edited_at: now } : existing) : [note, ...row.notes] }) }))
    return true
  }
  async function markNoteRead(studentId: string, noteId: string) {
    setRecords(current => ({ ...current, students: current.students.map(row => row.id !== studentId ? row : { ...row, notes: row.notes.map(note => note.id === noteId && note.read_at === null ? { ...note, read_at: new Date().toISOString() } : note) }) }))
    return true
  }
  return <ParentPortal live={{ ...portalRecords(records), session: null, booking: null, canWriteNotes: true, markNoteRead }} onSaveNote={saveNote} />
}

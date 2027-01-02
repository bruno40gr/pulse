'use client'

import { useEffect, useState } from 'react'
import { ParentPortal } from '@/components/parent-portal/ParentPortal'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { portalRecords, type FamilyRecords } from '@/lib/academy/parent-portal-records'
import type { FamilyAction } from '@/lib/academy/academy-family-preview'
import type { PreviewNote } from '@/lib/academy/academy-student-preview'
import { CURRICULUM_LINK, type NoteAttachment } from '@/lib/note-links'

const holder = { id: 'review-holder', firstName: 'Alex', lastName: 'Adams', email: 'alex.adams@example.com', phone: '(916) 555-0101', birthday: '1985-06-14' }
const seed: FamilyRecords = {
  familyOnly: true, emailSession: true, holderName: 'Alex Adams', accountId: 'review-family', today: '2027-01-01', holder,
  students: [
    { id: 'review-student-1', firstName: 'Emma', lastName: 'Adams', email: null, phone: null, birthday: '2015-04-12', self: false, canEdit: true, notes: [
      { id: 'review-note-1', text: 'Great work keeping a steady pulse today! Practice the first four exercises slowly before our next lesson.', timestamp: '2027-01-01T16:00:00Z', actor_name: 'Ms. Taylor', actor_id: 'review-teacher', audience: 'family', program: 'Piano', read_at: null, links: [CURRICULUM_LINK] },
      { id: 'review-note-2', text: 'We worked on the left-hand pattern and played it hands together for the first time.', timestamp: '2026-12-28T16:00:00Z', actor_name: 'Ms. Taylor', actor_id: 'review-teacher', audience: 'family', program: 'Piano', read_at: '2026-12-28T20:00:00Z' },
    ] },
    { id: 'review-student-2', firstName: 'Noah', lastName: 'Adams', email: null, phone: null, birthday: '2013-09-21', self: false, canEdit: true, notes: [
      { id: 'review-note-3', text: 'Excellent rehearsal with the band! Keep practicing the transitions between sections.', timestamp: '2026-12-30T18:00:00Z', actor_name: 'Mr. Jordan', actor_id: 'review-band-teacher', audience: 'family', program: 'Band', read_at: null },
    ] },
  ],
  subscriptions: [
    { id: 'review-piano', studentId: 'review-student-1', program: 'Piano', format: 'Private lesson', status: { key: 'active', label: 'Active' }, starts: '2026-09-01', ends: null, cadence: 'Monthly', rate: 16800, perLesson: false },
    { id: 'review-band', studentId: 'review-student-2', program: 'Band', format: 'Group lesson', status: { key: 'active', label: 'Active' }, starts: '2026-09-01', ends: null, cadence: 'Monthly', rate: 12000, perLesson: false },
    { id: 'review-guitar', studentId: 'review-student-2', program: 'Guitar', format: 'Private lesson', status: { key: 'active', label: 'Active' }, starts: '2026-11-01', ends: null, cadence: 'Monthly', rate: 16800, perLesson: false },
  ],
  lessons: [
    { id: 'review-lesson-1', studentId: 'review-student-1', enrollmentId: 'review-piano', program: 'Piano', date: '2027-01-04', time: '16:00', timezone: 'America/Los_Angeles', duration: 30, teacher: 'Ms. Taylor', room: 'Studio 2', makeup: false },
    { id: 'review-lesson-2', studentId: 'review-student-2', enrollmentId: 'review-guitar', program: 'Guitar', date: '2027-01-05', time: '17:00', timezone: 'America/Los_Angeles', duration: 30, teacher: 'Mr. Jordan', room: 'Studio 3', makeup: false },
    { id: 'review-lesson-3', studentId: 'review-student-2', enrollmentId: 'review-band', program: 'Band', date: '2027-01-07', time: '17:30', timezone: 'America/Los_Angeles', duration: 60, teacher: 'Mr. Jordan', room: 'Band room', makeup: false },
    { id: 'review-lesson-4', studentId: 'review-student-1', enrollmentId: 'review-piano', program: 'Piano', date: '2027-01-09', time: '10:30', timezone: 'America/Los_Angeles', duration: 30, teacher: 'Ms. Taylor', room: 'Studio 2', makeup: true },
    { id: 'review-lesson-5', studentId: 'review-student-1', enrollmentId: 'review-piano', program: 'Piano', date: '2027-01-11', time: '16:00', timezone: 'America/Los_Angeles', duration: 30, teacher: 'Ms. Taylor', room: 'Studio 2', makeup: false },
    { id: 'review-lesson-6', studentId: 'review-student-2', enrollmentId: 'review-guitar', program: 'Guitar', date: '2027-01-12', time: '17:00', timezone: 'America/Los_Angeles', duration: 30, teacher: 'Mr. Jordan', room: 'Studio 3', makeup: false },
    { id: 'review-lesson-7', studentId: 'review-student-2', enrollmentId: 'review-band', program: 'Band', date: '2027-01-14', time: '17:30', timezone: 'America/Los_Angeles', duration: 60, teacher: 'Mr. Jordan', room: 'Band room', makeup: false },
  ],
  credits: [
    { id: 'review-credit-1', studentId: 'review-student-1', date: '2026-12-21', program: 'Piano', duration: 30, expires: '2027-01-31' },
    { id: 'review-credit-2', studentId: 'review-student-2', date: '2026-12-22', program: 'Guitar', duration: 30, expires: '2027-01-31' },
  ],
  billingComplete: true,
  invoices: [
    { id: 'review-invoice-1', accountId: 'review-family', date: '2027-01-01', due: '2027-01-05', description: 'January tuition', total: 45600, paid: 28800 },
    { id: 'review-invoice-2', accountId: 'review-family', date: '2026-12-01', due: '2026-12-05', description: 'December tuition', total: 45600, paid: 45600 },
  ],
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
  async function saveContact(action: FamilyAction) {
    if (action.kind !== 'contact-details' || action.accountId !== records.accountId || action.contact.id !== holder.id) return 'Contact not available.'
    const { firstName, lastName, phone, birthday } = action.contact
    setRecords(current => ({ ...current, holderName: [firstName, lastName].join(' '), holder: { ...current.holder, firstName, lastName, phone: phone || null, birthday: birthday || null } }))
    return null
  }
  async function saveDependent(action: FamilyAction) {
    if (action.accountId !== records.accountId) return 'Contact not available.'
    if (action.kind === 'contact-details' && records.students.some(row => row.id === action.contact.id && row.canEdit)) {
      const { id, firstName, lastName, phone, email, birthday } = action.contact
      setRecords(current => ({ ...current, students: current.students.map(row => row.id === id ? { ...row, firstName, lastName, phone: phone || null, email: email || null, birthday: birthday || null } : row) }))
      return null
    }
    if (action.kind === 'child') {
      const { id, firstName, lastName, phone, email, birthday } = action
      setRecords(current => ({ ...current, students: [...current.students, { id, firstName, lastName, phone: phone || null, email: email || null, birthday: birthday || null, self: false, canEdit: true, notes: [] }] }))
      return null
    }
    return 'Contact not available.'
  }
  return <ParentPortal live={{ ...portalRecords(records), session: null, booking: null, canWriteNotes: true, markNoteRead, saveContact, saveDependent }} onSaveNote={saveNote} />
}

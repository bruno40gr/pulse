'use client'

import { useEffect, useRef, useState } from 'react'
import type { FamilyAction, PreviewContact } from '@/lib/academy/academy-family-preview'
import type { NoteAttachment } from '@/lib/academy/note-links'
import { ParentLogin, signOutParent } from './ParentLogin'
import { PrivateMakeups } from '@/components/academy/PrivateMakeups'
import { Button } from '@/components/academy/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { ParentPortal } from '@/components/parent-portal/ParentPortal'
import { portalRecords, type FamilyRecords, type PortalRecords } from '@/lib/academy/parent-portal-records'
import styles from '@/components/parent-portal/ParentPortal.module.css'

type Family = PortalRecords & Pick<FamilyRecords, 'familyOnly' | 'emailSession'>

export function FamilySchedule({ tenant, makeups: bookingEnabled, emailCodes = false }: { tenant: string; makeups: boolean; emailCodes?: boolean }) {
  const [login, setLogin] = useState(false)
  const [signOutFailed, setSignOutFailed] = useState(false)
  const [family, setFamily] = useState<Family | null>()
  const addition = useRef<{ fingerprint: string; id: string } | null>(null)
  const [revision, setRevision] = useState(0)
  const [checkingAccess, setCheckingAccess] = useState(false)
  function refresh() {
    setRevision(n => n + 1)
  }
  useEffect(() => {
    if (login) return
    const controller = new AbortController()
    const { signal } = controller
    function hide() { controller.abort(); setCheckingAccess(true) }
    function visibility() {
      if (document.hidden) hide()
      else if (signal.aborted) refresh()
    }
    function restore(event: PageTransitionEvent) { if (event.persisted) refresh() }
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', restore)
    document.addEventListener('visibilitychange', visibility)
    fetch('/api/academy/parent-portal?tenant=' + encodeURIComponent(tenant), { signal, cache: 'no-store' })
      .then(async response => {
        if (emailCodes && !signal.aborted && (response.status === 401 || response.status === 403)) {
          setFamily(undefined)
          setLogin(true)
          return
        }
        if (!response.ok) throw Error()
        const data: FamilyRecords = await response.json()
        if (!Array.isArray(data?.students) || !Array.isArray(data.lessons)) throw Error()
        if (!signal.aborted) {
          setFamily({ ...portalRecords(data), familyOnly: data.familyOnly, emailSession: data.emailSession })
          setCheckingAccess(false)
        }
      }).catch(() => { if (!signal.aborted) setFamily(null) })
    return () => {
      controller.abort()
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', restore)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [tenant, revision, login, emailCodes])

  if (login) return <ParentLogin tenant={tenant} onSuccess={() => setLogin(false)} />
  if (family === undefined) return <LoadingSkeleton label="Loading family schedule" variant="cards" />
  if (!family) return <main className={styles.content}><p role="alert">We couldn’t verify your family schedule.</p>
    <Button onClick={refresh}>Retry</Button></main>

  const session = !family.emailSession ? (emailCodes && <Button variant="secondary" size="sm" onClick={() => {
    setFamily(undefined)
    setLogin(true)
  }}>Family sign in</Button>) : <>
    <Button size="sm" variant="secondary" onClick={async () => {
      if (!await signOutParent(tenant)) { setSignOutFailed(true); return }
      setSignOutFailed(false)
      setFamily(undefined)
      setLogin(true)
    }}>Sign out</Button>
    {signOutFailed && <p role="alert">Couldn’t sign out. Please try again.</p>}
  </>
  const booking = bookingEnabled && (family.emailSession || family.familyOnly === false)
    ? (student: string) => <PrivateMakeups filterStudent={student} tenant={tenant} view={family.emailSession ? 'parent' : 'self'} onChanged={refresh} /> : null
  async function saveNote(student: string, text: string, note?: string, links: NoteAttachment[] = [], replyTo?: string) {
    if (!family?.emailSession) return false
    try {
      const response = await fetch('/api/academy/parent-portal/notes?tenant=' + encodeURIComponent(tenant), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student, text, note, links, reply_to: replyTo }),
      })
      if (!response.ok) return false
      const saved = (await response.json()).note
      if (!saved?.id || saved.audience !== 'family') return false
      setFamily(current => {
        if (!current || current.account.id !== family.account.id || current.account.holderId !== family.account.holderId) return current
        const students = current.data.students.map(child => child.id === student
          ? { ...child, notes: [saved, ...child.notes.filter(item => item.id !== saved.id)] } : child)
        return { ...current, data: { ...current.data, students } }
      })
      return true
    } catch { return false }
  }
  async function markNoteRead(student: string, note: string) {
    if (!family?.emailSession) return false
    try {
      const response = await fetch('/api/academy/parent-portal/notes?tenant=' + encodeURIComponent(tenant), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'read', student, note }),
      })
      if (!response.ok) return false
      const { read_at } = await response.json()
      if (typeof read_at !== 'string') return false
      setFamily(current => {
        if (!current || current.account.id !== family.account.id || current.account.holderId !== family.account.holderId) return current
        const students = current.data.students.map(child => child.id === student
          ? { ...child, notes: child.notes.map(item => item.id === note ? { ...item, read_at } : item) } : child)
        return { ...current, data: { ...current.data, students } }
      })
      return true
    } catch { return false }
  }
  async function saveDependent(action: FamilyAction) {
    if (!family?.emailSession || (action.kind !== 'child' && action.kind !== 'contact-details')) return 'Unable to save.'
    const fields = (person: Pick<PreviewContact, 'firstName' | 'lastName'> & Partial<PreviewContact>) => ({
      firstName: person.firstName, lastName: person.lastName, email: person.email || '', phone: person.phone || '', birthday: person.birthday || '',
    })
    const contact = fields(action.kind === 'child' ? action : action.contact)
    let body
    if (action.kind === 'child') {
      const fingerprint = JSON.stringify([family.account.id, contact])
      if (addition.current?.fingerprint !== fingerprint) addition.current = { fingerprint, id: crypto.randomUUID() }
      body = { operation: addition.current.id, contact }
    } else {
      const before = family.dependents.find(item => item.id === action.contact.id)
      if (!before || !family.editableChildren.includes(before.id)) return 'Unable to save.'
      body = { student: before.id, before: fields(before), contact }
    }
    try {
      const response = await fetch('/api/academy/parent-portal/dependents?tenant=' + encodeURIComponent(tenant), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      if (response.status === 409) return action.kind === 'child' ? 'Check your existing dependents for this student.' : 'This contact changed. Reload before editing.'
      if (response.status === 400) return 'Check the child’s contact details and birthday.'
      if (!response.ok || !(await response.json()).ok) return 'Unable to save this dependent.'
      addition.current = null
      refresh()
      return null
    } catch { return 'Unable to save this dependent.' }
  }
  async function saveContact(action: FamilyAction) {
    const before = family?.data.contacts?.find(person => person.id === family.account.holderId)
    if (!family?.emailSession || !before || action.kind !== 'contact-details' || action.contact.id !== before.id)
      return 'Unable to save contact.'
    const fields = ({ firstName, lastName, phone, birthday }: PreviewContact) =>
      ({ firstName, lastName, phone: phone || '', birthday: birthday || '' })
    try {
      const response = await fetch('/api/academy/parent-portal/contact?tenant=' + encodeURIComponent(tenant), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ before: fields(before), contact: fields(action.contact) }),
      })
      if (response.status === 409) return 'This contact changed. Reload before editing.'
      if (response.status === 400) return 'Check your contact details and birthday.'
      if (!response.ok || !(await response.json()).ok) return 'Unable to save contact.'
      refresh()
      return null
    } catch { return 'Unable to save contact.' }
  }
  // Retain the current tab and drafts while the same family revalidates.
  // A different holder must never inherit the previous household's state.
  // Ask uses the same authenticated projection as the portal. Only the tenant
  // travels over the wire. Discard results after a session or household switch.
  const readForAsk = async (signal: AbortSignal) => {
    const response = await fetch('/api/academy/parent-portal?tenant=' + encodeURIComponent(tenant), { signal, cache: 'no-store' })
    if (!response.ok) {
      if (!signal.aborted && (response.status === 401 || response.status === 403)) {
        setFamily(undefined)
        if (emailCodes) setLogin(true)
        else setFamily(null)
      }
      throw Error()
    }
    const data: FamilyRecords = await response.json()
    if (signal.aborted) throw Error()
    if (data.holder?.id !== family.account.holderId || (data.accountId ?? '') !== family.account.id ||
        data.emailSession !== family.emailSession || data.familyOnly !== family.familyOnly) {
      setFamily(undefined)
      refresh()
      throw Error()
    }
    const current = portalRecords(data)
    setFamily({ ...current, familyOnly: data.familyOnly, emailSession: data.emailSession })
    return current
  }
  return <div hidden={checkingAccess}><ParentPortal key={JSON.stringify([family.account.id, family.account.holderId, family.emailSession])} live={{ ...family, askRead: checkingAccess ? undefined : readForAsk, billingTenant: family.emailSession ? tenant : undefined, session, booking, saveDependent: family.emailSession ? saveDependent : undefined, changes: family.emailSession && bookingEnabled ? { tenant, refresh } : undefined, saveContact: family.emailSession ? saveContact : undefined, canWriteNotes: !!family.emailSession, markNoteRead: family.emailSession ? markNoteRead : undefined }} onSaveNote={saveNote} /></div>
}

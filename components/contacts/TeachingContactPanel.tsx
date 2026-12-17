'use client'

import { useEffect, useState } from 'react'
import type { Contact } from '@/app/dashboard/contacts/page'
import LiveContactPanel, { type ContactCapabilities } from './LiveContactPanel'
import { Notice, SlidePanel } from '@/components/ui'
import { ProfilePanelSkeleton } from '@/components/ui/ProfilePanelSkeleton'
import { useIsMobile } from '@/lib/useMediaQuery'
import { contactProfileFamilies } from '@/lib/contact-profile-family'
import { displayAccountHolders } from '@/lib/family-account'

/** One profile experience; the server determines full-contact or teacher-only access. */
export function TeachingContactPanel({ personId, tenantId, onClose }: { personId: string; tenantId: string; onClose: () => void }) {
  const mobile = useIsMobile()
  const [selectedId, setSelectedId] = useState(personId)
  const [revision, setRevision] = useState(0)
  const [loaded, setLoaded] = useState<{ person: Contact; roster: Contact[]; capabilities: ContactCapabilities; scoped: boolean } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setLoaded(null); setError('')
    const load = async () => {
      try {
        const params = new URLSearchParams({ tenant: tenantId })
        const [detail, list] = await Promise.all([
          fetch(`/api/contacts/${encodeURIComponent(selectedId)}?${params}`, { signal: controller.signal, cache: 'no-store' }),
          fetch(`/api/contacts?${params}`, { signal: controller.signal, cache: 'no-store' }),
        ])
        if (detail.status === 403 || list.status === 403) {
          const response = await fetch(`/api/academy/teacher-day/student?${params}&student_person_id=${encodeURIComponent(selectedId)}`, { signal: controller.signal, cache: 'no-store' })
          const result = await response.json()
          if (!response.ok || !result.contact) throw new Error(result.error || 'The student profile could not be loaded.')
          if (!controller.signal.aborted) setLoaded({ person: result.contact, roster: [], scoped: true, capabilities: { edit: false, readNotes: result.canReadNotes === true, editNotes: result.canWriteNotes === true } })
          return
        }
        const [person, roster] = await Promise.all([detail.json(), list.json()])
        if (!detail.ok || !list.ok || person?.id !== selectedId || !Array.isArray(roster)) throw new Error(person?.error || 'The contact profile could not be loaded.')
        if (!controller.signal.aborted) setLoaded({ person: { ...person, ...roster.find((row: Contact) => row.id === person.id), active_students: person.active_students, staff_id: person.staff_id, is_active: person.is_active }, roster, scoped: false, capabilities: {
          edit: list.headers.get('X-Contacts-Can-Edit') === 'true',
          readNotes: list.headers.get('X-Contacts-Can-Read-Notes') === 'true',
          editNotes: list.headers.get('X-Contacts-Can-Edit-Notes') === 'true',
        } })
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'The contact profile could not be loaded.')
      }
    }
    void load()
    return () => controller.abort()
  }, [selectedId, tenantId, revision])
  if (!loaded) return <SlidePanel isOpen onClose={onClose} fullScreen={mobile} width="65dvw" ariaLabel="Contact profile">
    {error ? <Notice variant="error">{error}</Notice> : <ProfilePanelSkeleton />}
  </SlidePanel>
  const families = contactProfileFamilies(loaded.roster, tenantId, loaded.person.id)
  const holderFamily = families.find(family => family.holders.some(holder => holder.id === loaded.person.id))
  const studentFamily = families.find(family => family.id === (loaded.person.family_account_id || loaded.person.account_id))
  const holder = studentFamily?.holders.find(person => person.id === loaded.person.account_holder_person_id) || studentFamily?.holders[0]
  return <LiveContactPanel key={selectedId} subject={holderFamily
    ? { kind: 'holder', person: loaded.person, students: holderFamily.students.filter(person => person.id !== selectedId), memberSince: holderFamily.students[0]?.account_member_since || null }
    : { kind: 'student', person: loaded.person }} tenantId={tenantId}
    teacherScoped={loaded.scoped} capabilities={loaded.capabilities} initialNotesTab="notes" onClose={onClose}
    familyPeople={families.flatMap(family => [...family.students, ...family.holders])}
    accountHolders={displayAccountHolders(families.flatMap(family => family.students))}
    accountHolderLink={holder ? { name: `${holder.first_name} ${holder.last_name}`.trim(), href: `/dashboard/contacts?contact=${encodeURIComponent(holder.id)}`, open: () => setSelectedId(holder.id) } : undefined}
    onContactDeleted={onClose} onFamilyChanged={() => setRevision(value => value + 1)}
    onOpenStudent={person => setSelectedId(person.id)} onOpenPerson={setSelectedId}
    onUpdated={person => setLoaded(current => current ? { ...current, person } : current)}
    onNotesUpdated={(id, field, notes) => setLoaded(current => current?.person.id === id ? { ...current, person: { ...current.person, [field]: notes } } : current)}
    onAccountUpdated={() => setRevision(value => value + 1)} />
}
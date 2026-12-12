'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import StaffEnrollment from './StaffEnrollment'
import { newStaffEnrollment, type StaffEnrollment as EnrollmentDraft } from '@/lib/enrollment/academy-staff-enrollment'
import type { EnrollmentDraftRecord } from '@/lib/enrollment/academy-enrollment-drafts'
import { createNativeAvailability, enrollmentProposal, nativeEnrollmentEvent, validNativeResult, uuid, type NativeSchool, type NativeEnrollmentProposal, type NativeEnrollmentResult } from '@/lib/enrollment/native-enrollment'
import { subscriptionScheduleEvent } from '@/lib/contact-subscription-schedule'
import { EnrollmentEditorSkeleton } from './EnrollmentEditorSkeleton'
import { EnrollmentLayout } from '@/components/ui/EnrollmentLayout'
import { enrollmentListPath } from '@/lib/enrollment/enrollment-routes'
import { Notice } from '@/components/ui/Notice'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { Checkbox } from '@/components/ui/Checkbox'
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/Modal'
import { InviteAccountHolder } from './InviteAccountHolder'

async function request(url: string, body?: unknown) {
  const response = await fetch(url, { cache: 'no-store', ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Enrollment could not be confirmed.')
  return data
}
function publish(tenant: string, result: NativeEnrollmentResult) {
  for (const event of [nativeEnrollmentEvent, subscriptionScheduleEvent]) {
    const detail = { tenantId: tenant, accountId: result.account_id, personIds: result.enrollments.map(e => e.person_id) }
    window.dispatchEvent(new CustomEvent(event, { detail }))
    if (typeof BroadcastChannel !== 'undefined') { const channel = new BroadcastChannel(event); channel.postMessage(detail); channel.close() }
  }
}
/** The connected editor remains the only enrollment composer. This host owns authority. */

/** The enrollment API reports this when the payer holds no account and no student is on one. */
function createsHousehold(result: unknown) {
  return Boolean(result && typeof result === 'object' && (result as { creates_household?: unknown }).creates_household === true)
}
function payerName(proposal: NativeEnrollmentProposal) {
  const payer = proposal.students.find(student => student.id === proposal.contact.id)
  return [payer?.firstName, payer?.lastName].filter(Boolean).join(' ') || 'this contact'
}

export default function NativeEnrollmentHost({ tenantId, draftId: openedDraftId, initialRecord, onClose, startSingle = false }: { tenantId: string; draftId?: string; initialRecord?: EnrollmentDraftRecord; onClose?: () => void; startSingle?: boolean }) {
  const [loaded, setLoaded] = useState<{ school: NativeSchool; record: EnrollmentDraftRecord } | null>(null)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [confirmed, setConfirmed] = useState(false)
  const [approval, setApproval] = useState<{ proposal: NativeEnrollmentProposal; result: NativeEnrollmentResult; token: string; expires: number } | null>(null)
  const [discardReview, setDiscardReview] = useState(false)
  const [editorVersion, setEditorVersion] = useState(0)
  const [saved, setSaved] = useState<NativeEnrollmentResult | null>(null), [contactEmail, setContactEmail] = useState('')
  const [ambiguous, setAmbiguous] = useState(false), [clock, setClock] = useState(Date.now())
  const gate = useRef(false), draftRevision = useRef(0), operation = useRef(''), draftId = useRef('')
  const router = useRouter()
  // Autosave: every change settles for a moment, then one write. Writes are serialised so a burst of
  // edits cannot race the revision the gateway checks.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const queued = useRef<{ draft: EnrollmentDraft; step: number; reviewedSteps: number[] } | null>(null)
  const writingTask = useRef<Promise<boolean> | null>(null), writtenPayload = useRef('')
  const lessonIds = useRef<Record<string, { enrollment: string; series: string }>>({})
  const latest = useRef<EnrollmentDraftRecord | null>(null), pending = useRef<NativeEnrollmentProposal | null>(null)
  const schoolForAvailability = loaded?.school
  const availability = useMemo(() => schoolForAvailability ? createNativeAvailability(schoolForAvailability) : undefined, [schoolForAvailability])
  const endpoint = `/api/academy/enrollments?tenant=${encodeURIComponent(tenantId)}`
  useEffect(() => {
    let active = true
    const params = new URLSearchParams(window.location.search)
    const id = openedDraftId || params.get('draft_id') || initialRecord?.id || crypto.randomUUID()
    draftId.current = id
    operation.current = id
    if (!uuid(id)) { setError('Invalid enrollment draft identity.'); return }
    void Promise.all([request(endpoint), request(`${endpoint}&draft_id=${id}`), request(`${endpoint}&operation_id=${id}`)]).then(([school, draft, status]) => {
      if (!active) return
      if (status.saved) {
        if (!validNativeResult(status.result, status.proposal, false)) throw new Error('Saved enrollment requires review.')
        setSaved(status.result); return
      }
      if (!Array.isArray(school.levels) || !Array.isArray(school.people) || !Array.isArray(school.services) || !Array.isArray(school.teachers) || !Array.isArray(school.rooms) || !Array.isArray(school.occurrences) || !Array.isArray(school.blocks) || !Number.isSafeInteger(school.revision)) throw new Error('Enrollment inputs could not be verified.')
      draftRevision.current = draft.revision
      const record: EnrollmentDraftRecord = draft.record || initialRecord || { id, entryLesson: startSingle ? { frequency: 'À-la-carte' } : undefined, draft: { ...newStaffEnrollment(), payment: 'later' }, step: 0, reviewedSteps: [], started: false, updatedAt: new Date().toISOString() }
      if (record.completedAt || record.draft.payment !== 'later' || record.draft.consent.termsAccepted || record.draft.consent.serviceSms) throw new Error('This draft contains prototype completion, payment or consent state and cannot be used for native enrollment.')
      latest.current = record
      // A resumed draft is already stored; announcing it back must not rewrite it.
      writtenPayload.current = payload(record.draft, record.step, record.reviewedSteps)
      setLoaded({ school, record })
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [endpoint, initialRecord, openedDraftId, startSingle])
  useEffect(() => {
    if (!approval) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [approval])
  useEffect(() => () => { if (saveTimer.current) clearTimeout(saveTimer.current) }, [])
  function record(draft: EnrollmentDraft, step: number, reviewedSteps: number[]): EnrollmentDraftRecord {
    return { ...(latest.current || loaded!.record), id: draftId.current, draft: structuredClone(draft), step, reviewedSteps, started: true, updatedAt: new Date().toISOString() }
  }
  async function saveDraft(draft: EnrollmentDraft, step: number, reviewedSteps: number[]) {
    const value = record(draft, step, reviewedSteps)
    const result = await request(endpoint, { action: 'draft_save', draft_id: draftId.current, revision: draftRevision.current, record: value })
    if (result.revision !== draftRevision.current + 1) throw new Error('Draft save could not be verified.')
    draftRevision.current = result.revision; latest.current = value
    // The saved record is the baseline discard returns to, so it has to advance with every write.
    setLoaded(current => current ? { ...current, record: value } : current)
  }
  function payload(draft: EnrollmentDraft, step: number, reviewedSteps: number[]) {
    return JSON.stringify({ draft, step, reviewedSteps })
  }
  /** Writes the pending change, and anything queued behind it. Returns whether everything landed.
   * One drain at a time: a caller that arrives mid-write joins that write instead of starting another. */
  function drainDrafts(): Promise<boolean> {
    if (writingTask.current) return writingTask.current
    const task = (async () => {
      try {
        while (queued.current) {
          const next = queued.current
          queued.current = null
          await saveDraft(next.draft, next.step, next.reviewedSteps)
        }
        return true
      } catch (cause) {
        // The same change may be saved again once its failure is on screen.
        writtenPayload.current = ''
        setError(cause instanceof Error ? cause.message : 'The draft could not be saved.')
        return false
      } finally { writingTask.current = null }
    })()
    writingTask.current = task
    return task
  }
  function queueDraftSave(draft: EnrollmentDraft, step: number, reviewedSteps: number[]) {
    latest.current = record(draft, step, reviewedSteps)
    if (ambiguous) return
    // Nothing has been chosen yet, so there is no enrollment to list. Opening the composer must not
    // leave an empty row behind.
    if (!draft.contact && !draft.student && !draft.additionalStudents.length) return
    // Each write re-renders the host, and the editor then re-announces the change it just made. A
    // payload that is already queued or written is that echo, not a new edit; queueing it again would
    // write the same draft forever.
    const next = payload(draft, step, reviewedSteps)
    if (next === writtenPayload.current) return
    writtenPayload.current = next
    queued.current = { draft, step, reviewedSteps }
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => { saveTimer.current = null; void drainDrafts() }, 800)
  }
  function closeEditor() {
    if (onClose) onClose()
    else router.push(enrollmentListPath)
  }
  async function saveAndClose(draft: EnrollmentDraft, step: number, reviewedSteps: number[]) {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
    if (!loaded?.record.started && !writingTask.current && !draft.contact && !draft.student && !draft.additionalStudents.length) { closeEditor(); return }
    // A write may already be in flight; join it rather than start a second one, then write this click.
    if (writingTask.current) await writingTask.current
    queued.current = { draft, step, reviewedSteps }
    writtenPayload.current = payload(draft, step, reviewedSteps)
    if (!await drainDrafts()) throw new Error('The draft could not be saved. Please try again.')
    setError('')
    closeEditor()
  }

  function discardChanges() {
    if (gate.current || busy || ambiguous || !loaded) return
    latest.current = structuredClone(loaded.record)
    lessonIds.current = {}
    pending.current = null
    setApproval(null); setDiscardReview(false); setConfirmed(false)
    setError(''); setContactEmail('')
    setEditorVersion(version => version + 1)
  }
  async function preview(draft: EnrollmentDraft, step: number, reviewedSteps: number[]) {
    if (ambiguous) throw new Error('Verify the previous save before making another booking.')
    const value = record(draft, step, reviewedSteps)
    for (const l of draft.lessons) lessonIds.current[l.id] ||= { enrollment: crypto.randomUUID(), series: crypto.randomUUID() }
    const proposal = enrollmentProposal(value, loaded!.school, operation.current, lessonIds.current)
    const result = await request(endpoint, { action: 'preview', proposal })
    const token: unknown = result.preview_token, expires: unknown = result.expires_in_seconds
    if (!validNativeResult(result, proposal, true) || typeof token !== 'string' || expires !== 300) throw new Error('Enrollment preview could not be verified.')
    latest.current = value; setContactEmail(value.draft.contact?.email || ''); setError(''); setConfirmed(false)
    setApproval({ proposal, result, token, expires: Date.now() + 300000 }); setDiscardReview(false)
  }
  async function reconcile() {
    const status = await request(`${endpoint}&operation_id=${operation.current}`)
    if (!status.saved) throw new Error('No confirmed receipt is available yet. Keep this operation and verify again; do not create a replacement booking.')
    const p = pending.current
    if (!p || JSON.stringify(status.proposal) !== JSON.stringify(p)) {
      // JSONB key ordering is not a semantic difference.
      const canonical = (v: unknown): string => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object' ? `{${Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}` : JSON.stringify(v)
      if (!p || canonical(status.proposal) !== canonical(p)) throw new Error('Saved operation differs from this review. Owner review is required.')
    }
    if (!validNativeResult(status.result, p!, false)) throw new Error('Saved enrollment receipt could not be verified.')
    setSaved(status.result); setAmbiguous(false); setApproval(null); publish(tenantId, status.result)
  }
  async function apply() {
    if (gate.current || !approval || !confirmed || approval.expires <= Date.now()) return
    gate.current = true; setBusy(true); setError(''); pending.current = approval.proposal
    try {
      const result = await request(endpoint, { action: 'apply', proposal: approval.proposal, preview_token: approval.token })
      if (!validNativeResult(result, approval.proposal, false)) throw new Error('Enrollment confirmation was incomplete.')
      // An HTTP success alone is not confirmation: read the immutable operation receipt.
      await reconcile()
    } catch (cause) {
      setAmbiguous(true)
      try { await reconcile() }
      catch (reconcileError) {
        const first = cause instanceof Error ? cause.message : 'Save could not be confirmed.'
        const second = reconcileError instanceof Error ? reconcileError.message : 'Verify the saved operation before retrying.'
        setError(first === second ? first : `${first} ${second}`)
      }
    } finally { gate.current = false; setBusy(false) }
  }
  function verify() {
    if (gate.current) return
    gate.current = true; setBusy(true)
    void reconcile().catch(e => setError(e instanceof Error ? e.message : 'Saved operation could not be verified.')).finally(() => { gate.current = false; setBusy(false) })
  }
  const closeAction = <Button variant="secondary" onClick={closeEditor}>Close</Button>
  if (saved) return <EnrollmentLayout title="Booking" width="expanded" currentStep={0} actions={closeAction}><DenseSectionPanel title="Enrollment and schedule saved">
    <Notice>Saved atomically. Payment has not been collected. Account-holder registration and terms acceptance are still required; no invitation has been sent.</Notice>
    <p>Operation receipt: {saved.operation_id}</p>
    {saved.enrollments.map(e => <p key={e.enrollment_id}>{e.series.occurrences.length} confirmed lessons · {e.series.starts_on} through {e.series.through_date} · {e.series.timezone}</p>)}
    <Button onClick={() => { window.location.href = '/dashboard/contacts' }}>Review account and student panels</Button>
    {saved.contact_person_id && <InviteAccountHolder tenantId={tenantId} accountId={saved.account_id} personId={saved.contact_person_id} email={contactEmail} />}
  </DenseSectionPanel></EnrollmentLayout>
  if (!loaded) return error ? <EnrollmentLayout title="Enroll a student" width="expanded" currentStep={0} actions={closeAction}><Notice variant="warning">{error}</Notice></EnrollmentLayout> : <EnrollmentEditorSkeleton single={startSingle} />
  if (!loaded.school.services.length || !loaded.school.teachers.length || !loaded.school.rooms.length) return <EnrollmentLayout title="Enroll a student" width="expanded" currentStep={0} actions={closeAction}><Notice variant="warning">Native enrollment is blocked until private services, qualified native instructors, reviewed rooms and availability are configured. No sample data is substituted.</Notice></EnrollmentLayout>
  const payerPeople = process.env.NEXT_PUBLIC_ENABLE_ACCOUNT_PAYER === 'true'
    ? (loaded.school.payerAccounts || []).map(account => ({
        id: `account:${account.account_id}`,
        firstName: account.name,
        lastName: '(account)',
        email: account.email,
        phone: account.phone,
        birthday: '',
        activeTeacher: false,
        accountId: account.account_id,
        accountHolder: true,
      }))
    : []
  return <>
    {error && <Notice variant="warning">{error}</Notice>}
    {ambiguous && <><Notice variant="warning">This save is not yet confirmed. Verify the operation receipt before closing or retrying; a second booking could duplicate it.</Notice><Button disabled={busy} onClick={verify}>Verify saved operation</Button></>}
    <fieldset disabled={ambiguous || busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <StaffEnrollment key={editorVersion} singleSession={loaded.record.entryLesson?.frequency === 'À-la-carte'} native={{ levels: loaded.school.levels, rooms: loaded.school.rooms, initialDate: loaded.school.starts_on }} initialRecord={loaded.record} availablePeople={[...loaded.school.people, ...payerPeople]} academyTeachers={loaded.school.teachers} services={loaded.school.services} availability={availability} onSaveAndClose={saveAndClose} onComplete={preview} onDraftChange={queueDraftSave} />
    </fieldset>
    {approval && !discardReview && <Modal isOpen ariaLabel="Review native enrollment" size="wide" onClose={busy ? undefined : () => setDiscardReview(true)} closeOnEscape={!busy} closeOnBackdrop={!busy}>
      <ModalHeader title="Review enrollment and schedule" onClose={busy ? undefined : () => setDiscardReview(true)} />
      <ModalBody><Notice>No records have been saved by this preview. Review every student, date, instructor and room before creating the enrollment.</Notice>
        {createsHousehold(approval.result) && <Notice variant="warning">This enrollment will start a new account for {payerName(approval.proposal)}. If the family already has one, close this review and choose their existing contact or household as the payer.</Notice>}
        {ambiguous && <><Notice variant="warning">{error || 'This save is not yet confirmed.'}</Notice><Button disabled={busy} onClick={verify}>Verify saved operation</Button></>}
        {approval.result.enrollments.map((e, i) => { const l = approval.proposal.lessons[i], person = approval.proposal.students.find(s => s.id === l.student_key), teacher = loaded.school.teachers.find(t => t.id === l.teacher_person_id); return <DenseSectionPanel key={e.enrollment_id} title={`${person?.firstName} ${person?.lastName}`}>
          <p>{loaded.school.services.find(s => s.id === l.service_id)?.values.name} · {loaded.school.levels.find(level => level.id === l.level_id)?.name} · {l.format === 'group' ? 'Group' : l.format === 'semi-private' ? 'Semi-private' : 'Private'} · {teacher?.name} · {l.duration_minutes} minutes · {l.frequency}</p>
          <p>{loaded.school.rooms.find(r => r.room_id === l.room_id)?.name} · {e.series.timezone}</p>
          {e.series.occurrences.map(o => <p key={o.original_date}>{o.wall_start.replace('T', ' ')} · {o.duration_minutes} min</p>)}
        </DenseSectionPanel> })}
        <Checkbox label="I reviewed these students, account-holder identity, lesson dates, assigned instructors and rooms. This does not accept terms for the account holder." checked={confirmed} disabled={busy || ambiguous} onChange={e => setConfirmed(e.target.checked)} />
        {approval.expires <= clock && <Notice variant="warning">This review expired. Close it and review again.</Notice>}
        <Button disabled={busy || ambiguous || !confirmed || approval.expires <= clock} onClick={() => void apply()}>{busy ? 'Saving and verifying…' : 'Create reviewed enrollment and schedule'}</Button>
      </ModalBody>
    </Modal>}
    {discardReview && approval && <Modal isOpen ariaLabel="Discard unsaved changes" size="sm" layout="content" onClose={busy ? undefined : () => setDiscardReview(false)} closeOnEscape={!busy} closeOnBackdrop={!busy}>
      <ModalHeader title="Discard unsaved changes?" onClose={busy ? undefined : () => setDiscardReview(false)} />
      <ModalBody><p style={{ margin: 0 }}>Your unsaved enrollment changes will be lost.</p></ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={() => setDiscardReview(false)}>Keep editing</Button>
        <Button variant="destructive" disabled={busy || ambiguous} onClick={discardChanges}>Discard changes</Button>
      </ModalFooter>
    </Modal>}
  </>
}
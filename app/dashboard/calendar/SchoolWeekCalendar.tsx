'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import AcademyCalendar from '@/components/academy/odeon-demo/AcademyCalendar'
import type { FamilyPreviewData } from '@/lib/academy/academy-family-preview'
import type { MakeupPreviewState } from '@/lib/academy/academy-makeup-preview'
import type { SetupRecord } from '@/lib/school-setup-content'
import { bookedMakeupDate, type CalendarOccurrence } from '@/lib/academy/beta-academy-calendar'
import { createAcademyWorkspaceProjection } from '@/lib/academy/academy-workspace-projection'
import { createAcademyWorkspaceWriter } from '@/lib/academy/academy-workspace-writer'
import { createSchoolOnboardingWorkspace } from '@/lib/academy/academy-workspace-initialization'
import { readAcademyWorkspaceResponse, validAcademyWorkspace } from '@/lib/academy/academy-workspace-storage'
import { CalendarWorkspaceSkeleton } from '@/components/ui/WorkspaceSkeletons'
import { enrollmentEditorPath, enrollmentListPath } from '@/lib/enrollment/enrollment-routes'
import { Modal, ModalHeader, ModalBody } from '@/components/ui/Modal'
import { PrivateMakeups } from '@/components/academy/PrivateMakeups'
import { Notice } from '@/components/ui/Notice'
import { SchedulingConsequenceModal, type ConsequenceModalState } from '@/components/calendar/SchedulingConsequenceModal'
import type { ChangeInitiator, SchedulingConsequencePreview } from '@/lib/scheduling-financial-consequences'

// Calendar timestamps are school wall times. Keep the same day in every browser timezone.
const lessonTime = (wall: string) => new Date(wall + 'Z').toLocaleString('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
})

const emptyMakeups: MakeupPreviewState = { items: [], absences: [] }

/** The school's own week. No sample rows; nothing is fabricated when data is absent. */
export default function SchoolWeekCalendar() {
  const [financialReview, setFinancialReview] = useState(false)
  const router = useRouter()
  const params = useSearchParams()
  const requestedBooking = params.get('add_booking')
  const [data, setData] = useState<FamilyPreviewData | null>(null)
  const [setup, setSetup] = useState<Record<string, SetupRecord[]> | null>(null)
  const [externalOccurrences, setExternalOccurrences] = useState<CalendarOccurrence[]>([])
  const [error, setError] = useState('')
  const [canManageMakeups, setCanManageMakeups] = useState(false)
  const [makeup, setMakeup] = useState<{ enrollment: string; showBooking: (date: string, id: string) => void } | null>(null)
  const activeMakeup = useRef<typeof makeup>(null)
  const closeMakeups = () => { activeMakeup.current = null; setMakeup(null) }
  const reloadVersion = useRef(0)
  const [refreshError, setRefreshError] = useState('')
  const [eventAccess, setEventAccess] = useState({ manage: false, unavailable: false })
  const [pendingConsequence, setPendingConsequence] = useState<{
    modal: ConsequenceModalState
    busy: boolean
    error: string
    onConfirm: () => Promise<void>
    onCancel: () => Promise<void>
  } | null>(null)
  const writer = useRef<ReturnType<typeof createAcademyWorkspaceWriter> | null>(null)
  const loaded = useRef(false)
  // The corrections endpoint addresses one school explicitly, so the grid carries the id the
  // calendar read was scoped to rather than assuming the server will infer it.
  const tenant = useRef('')

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const response = await fetch('/api/academy/workspace', { cache: 'no-store' })
        const result = await readAcademyWorkspaceResponse(response)
        if (!response.ok) throw new Error(result.error || 'School calendar could not be loaded.')
        const initial = result.state === null && result.revision === 0 ? createSchoolOnboardingWorkspace() : result.state
        if (!validAcademyWorkspace(initial)) throw new Error('No live school workspace has been provisioned.')
        if (cancelled) return
        const projection = createAcademyWorkspaceProjection(initial)
        writer.current = createAcademyWorkspaceWriter({
          tenant: '', revision: result.revision, state: initial, request: fetch,
          prepareState: projection.persist,
          onSaved: state => projection.acknowledge(state),
          onStatus() {},
          onError: cause => setError(cause.message),
        })
        setData(projection.state.snapshot.data)
        setSetup(projection.state.setup)
        const calendar = await fetch('/api/academy/operational-calendar', { cache: 'no-store' })
          .then(response => response.ok ? response.json() : { occurrences: [] })
          .catch(() => ({ occurrences: [] }))
        if (!cancelled) {
          tenant.current = typeof calendar.tenant === 'string' ? calendar.tenant : ''
          setFinancialReview(calendar.financialReview === true)
          setCanManageMakeups(calendar.canManageMakeups === true)
          setExternalOccurrences(Array.isArray(calendar.occurrences) ? calendar.occurrences : [])
          setEventAccess({ manage: calendar.canManageEvents === true, unavailable: calendar.eventsUnavailable === true })
        }
        loaded.current = true
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'School calendar could not be loaded.')
      }
    }
    void load()
    return () => { cancelled = true; writer.current?.dispose(); writer.current = null; loaded.current = false }
  }, [])

  useEffect(() => {
    if (!loaded.current || !data || !setup) return
    void writer.current?.enqueue({ snapshot: { data, makeups: emptyMakeups }, setup })
  }, [data, setup])

  const apply = useCallback((change: (current: FamilyPreviewData) => FamilyPreviewData) => {
    setData(current => (current ? change(current) : current))
  }, [])
  const reloadOccurrences = useCallback(async (saved = 'Change saved.') => {
    const version = ++reloadVersion.current
    const calendar = await fetch('/api/academy/operational-calendar', { cache: 'no-store' })
      .then(response => response.ok ? response.json() : response.status === 401 || response.status === 403 ? { denied: true } : null)
      .catch(() => null)
    if (version !== reloadVersion.current) return
    if (calendar && (calendar.denied || calendar.tenant !== tenant.current)) {
      setError('Calendar access changed. Reload the page.')
      return
    }
    if (!Array.isArray(calendar?.occurrences)) {
      setRefreshError(saved + ' Calendar could not refresh. Reload the page to see the latest lessons.')
      return
    }
    setRefreshError('')
    setFinancialReview(calendar.financialReview === true)
    setCanManageMakeups(calendar.canManageMakeups === true)
    setExternalOccurrences(calendar.occurrences)
    setEventAccess({ manage: calendar.canManageEvents === true, unavailable: calendar.eventsUnavailable === true })
    return calendar.occurrences as CalendarOccurrence[]
  }, [])

  async function makeupChanged(bookedId: string | null) {
    const lessons = await reloadOccurrences(bookedId ? 'Makeup scheduled.' : 'Makeup cancelled.')
    // Closing the picker or opening another student while loading cancels navigation.
    if (!makeup || activeMakeup.current !== makeup) return
    if (!lessons) return closeMakeups()
    if (!bookedId) return
    const booked = bookedMakeupDate(lessons, bookedId)
    closeMakeups()
    if (booked) makeup.showBooking(booked, bookedId)
    else setRefreshError('Makeup scheduled. Reload Calendar to see the lesson.')
  }

  /** A lesson that lives in the database is previewed for both calendar conflicts and
   *  financial/makeup-credit consequences before anything moves or cancels. */
  const correctLesson = useCallback(async (input: {
    occurrenceId: string
    status: 'confirmed' | 'cancelled'
    date?: string
    time?: string
    teacher?: string
    initiator?: Exclude<ChangeInitiator, 'staff'>
    reason?: string
  }): Promise<string | null | undefined> => {
    const occurrence = externalOccurrences.find(item => item.id === input.occurrenceId)
    if (!occurrence) return 'That lesson is no longer on the calendar. Reload the page.'
    if (!occurrence.seriesId || occurrence.seriesRevision === undefined) return 'This lesson cannot be changed here yet.'
    const matches = new Set(externalOccurrences
      .filter(item => item.teacherName === input.teacher && item.teacherId)
      .map(item => item.teacherId))
    if (input.teacher && matches.size > 1) return 'Two teachers share this name. Select a different teacher.'
    const teacherId = input.teacher ? [...matches][0] : occurrence.teacherId
    if (!teacherId) return `There is no teacher on this calendar called ${input.teacher}.`

    const wallStart = input.date && input.time
      ? `${input.date}T${input.time}:00`
      : `${occurrence.date}T${occurrence.start}:00`
    const originalWallStart = `${occurrence.date}T${occurrence.start}:00`
    const durationMinutes = Number(occurrence.end.slice(0, 2)) * 60 + Number(occurrence.end.slice(3)) - (Number(occurrence.start.slice(0, 2)) * 60 + Number(occurrence.start.slice(3)))
    const reason = input.reason?.trim() || (input.status === 'cancelled' ? 'Cancelled in the calendar' : 'Moved in the calendar')
    const body = {
      series_id: occurrence.seriesId,
      revision: occurrence.seriesRevision,
      reason,
      scope: 'occurrence',
      patch: {
        occurrence_id: occurrence.id,
        wall_start: wallStart,
        duration_minutes: durationMinutes,
        teacher_person_id: teacherId,
        location: occurrence.location || '',
        room: occurrence.room || '',
        status: input.status,
      },
    }
    const postCorrection = async (action: string, fingerprint?: string) => {
      const response = await fetch(`/api/academy/operational-calendar/corrections?tenant=${encodeURIComponent(tenant.current)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fingerprint ? { action, ...body, preview_fingerprint: fingerprint } : { action, ...body }),
      })
      const payload = await response.json().catch(() => null)
      return { ok: response.ok, data: payload }
    }
    const postConsequence = async (payload: Record<string, unknown>) => {
      const response = await fetch(`/api/academy/operational-calendar/consequences?tenant=${encodeURIComponent(tenant.current)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const result = await response.json().catch(() => null)
      return { ok: response.ok, status: response.status, data: result }
    }

    try {
      const calendarPreview = await postCorrection('preview')
      if (!calendarPreview.ok) return calendarPreview.data?.error || 'The change could not be reviewed.'

      if (!financialReview) {
        const applied = await postCorrection(input.status === 'cancelled' ? 'cancel' : 'apply', calendarPreview.data?.fingerprint)
        if (!applied.ok) return applied.data?.error || 'The change could not be saved.'
        await reloadOccurrences()
        return null
      }
      if (occurrence.studentIds?.length !== 1) {
        return 'Shared lessons need separate review. The lesson is unchanged.'
      }

      const kind = input.status === 'cancelled' ? 'cancel_lesson' : 'reschedule_one_time'
      const initiator = input.status === 'cancelled' ? input.initiator : 'staff'
      if (!initiator) return 'Choose who requested the cancellation.'
      const studentPersonId = occurrence.studentIds[0]
      if (!studentPersonId || !occurrence.enrollmentId) return 'The billing account could not be verified. The lesson is unchanged.'
      const consequenceRes = await postConsequence({
        action: 'preview',
        proposal: {
          kind,
          initiator,
          scope: 'occurrence',
          studentPersonId,
          enrollmentId: occurrence.enrollmentId,
          seriesId: occurrence.seriesId,
          occurrenceId: occurrence.id,
          originalWallStart,
          proposedWallStart: wallStart,
          ...(kind === 'reschedule_one_time' ? { proposedTeacherId: teacherId } : {}),
          currentDurationMinutes: durationMinutes,
          reason,
        },
      })
      if (!consequenceRes.ok) return consequenceRes.data?.error || 'The change could not be reviewed.'
      const serverPreview = consequenceRes.data?.preview as (SchedulingConsequencePreview & { proposalId: string; originalTeacherId?: string; proposedTeacherId?: string; retainedBillingDate?: string }) | undefined
      if (kind === 'reschedule_one_time' && (serverPreview?.proposedTeacherId !== teacherId || serverPreview.originalTeacherId !== occurrence.teacherId)) {
        return 'The teacher could not be verified. Review the lesson again.'
      }
      if (!serverPreview?.proposalId || !serverPreview.fingerprint || !serverPreview.financial || !serverPreview.makeup) {
        return 'The financial review is incomplete. The lesson is unchanged.'
      }
      const moving = kind === 'reschedule_one_time'
      if (moving && (!serverPreview.retainedBillingDate || !serverPreview.canConfirm || serverPreview.requiresReview
        || serverPreview.financial.adjustmentKind !== 'none' || serverPreview.financial.balanceDeltaCents !== 0
        || serverPreview.makeup.action !== 'preserve' || serverPreview.makeup.delta !== 0)) {
        return 'The lesson could not be moved at its original price. Check the enrollment before trying again.'
      }
      const changingTeacher = teacherId !== occurrence.teacherId
      return await new Promise<string | null | undefined>(resolve => {
        const commitRequestId = crypto.randomUUID()
        const handleCancel = async () => {
          setPendingConsequence(current => (current ? { ...current, busy: true, error: '' } : null))
          await postConsequence({
            action: 'commit',
            decision: 'declined',
            requestId: crypto.randomUUID(),
            proposalId: serverPreview.proposalId,
            fingerprint: serverPreview.fingerprint,
          }).catch(() => null)
          setPendingConsequence(null)
          resolve(undefined)
        }

        const handleConfirm = async () => {
          if (!serverPreview.canConfirm) return
          setPendingConsequence(current => (current ? { ...current, busy: true, error: '' } : null))
          try {
            const committed = await postConsequence({
              action: 'commit',
              decision: 'confirmed',
              requestId: commitRequestId,
              proposalId: serverPreview.proposalId,
              fingerprint: serverPreview.fingerprint,
            })
            if (!committed.ok) {
              setPendingConsequence(current => (current ? { ...current, busy: false, error: committed.data?.error || 'The change could not be saved.' } : null))
              return
            }
            setPendingConsequence(null)
            await reloadOccurrences()
            resolve(null)
          } catch {
            setPendingConsequence(current => (current ? { ...current, busy: false, error: 'The change could not be saved. Reload and check the lesson.' } : null))
          }
        }

        setPendingConsequence({
          modal: {
            title: moving ? 'Reschedule lesson' : 'Review cancellation',
            arrangementSummary: moving
              ? [occurrence.title, !changingTeacher && occurrence.teacherName].filter(Boolean).join(' · ')
              : `Cancel ${occurrence.title} on ${lessonTime(originalWallStart)} (${reason}).`,
            move: moving ? {
              from: lessonTime(originalWallStart),
              to: lessonTime(wallStart),
              originalTeacher: changingTeacher ? occurrence.teacherName : undefined,
              newTeacher: changingTeacher ? input.teacher : undefined,
            } : undefined,
            preview: serverPreview,
          },
          busy: false,
          error: '',
          onConfirm: handleConfirm,
          onCancel: handleCancel,
        })
      })
    } catch {
      return 'The change could not be saved. Reload and check the lesson.'
    }
  }, [externalOccurrences, reloadOccurrences, financialReview])
  const updateSetup = useCallback((next: Record<string, SetupRecord[]>) => setSetup(next), [])
  const exit = useCallback(() => router.push('/dashboard/calendar'), [router])
  const openEvents = (id?: string, instructor?: string) => {
    const query = new URLSearchParams()
    if (tenant.current) query.set('tenant', tenant.current)
    if (id) query.set('event_id', id)
    if (instructor) query.set('instructor_id', instructor)
    router.push(`/dashboard/events?${query}`)
  }

  if (error) return <Notice variant="error">{error}</Notice>
  if (!data || !setup) return <CalendarWorkspaceSkeleton />

  // The school's own day, not UTC: after 4pm in the Pacific the UTC date is already tomorrow.
  const timezone = setup.school?.[0]?.values?.timezone || 'America/Los_Angeles'
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date())

  const path = requestedBooking === 'service' || requestedBooking === 'studio' || requestedBooking === 'rehearsal' || requestedBooking === 'event' || requestedBooking === 'duty' || requestedBooking === 'block' ? requestedBooking : undefined

  return <>
    {refreshError && <Notice variant="error">{refreshError}</Notice>}
    {eventAccess.unavailable && <Notice variant="error">Saved events could not be loaded. Reload Calendar to try again.</Notice>}<AcademyCalendar
    initialBooking={path ? { path, fromChooser: params.get('from') === 'chooser', date: today, time: '15:00', duration: 30 } : undefined}
    onBookingClose={() => { if (path) router.replace('/dashboard/calendar', { scroll: false }) }}
    data={data}
    setup={setup}
    groups={[]}
    events={[]}
    load={[]}
    makeups={emptyMakeups}
    today={today}
    canCreateBookings
    canCreateLessons
    onStartLesson={single => router.push(enrollmentEditorPath(crypto.randomUUID(), single))}
    onChooseEvent={eventAccess.manage ? instructor => openEvents(undefined, instructor) : undefined}
    onOpenEvent={eventAccess.manage ? id => openEvents(id) : undefined}
    externalOccurrences={externalOccurrences}
    onPrivateMakeups={canManageMakeups ? (enrollment, showBooking) => {
      activeMakeup.current = { enrollment, showBooking }
      setMakeup(activeMakeup.current)
    } : undefined}
    financialReview={financialReview}
    onLessonCorrection={correctLesson}
    onCancelBooking={async id => {
      const current = data.calendarBookings?.find(item => item.id === id)
      if (!current || current.status !== 'Scheduled') return false
      const next: FamilyPreviewData = { ...data, calendarBookings: data.calendarBookings?.map(item =>
        item.id === id ? { ...item, status: 'Cancelled' } : item) }
      const saved = await writer.current?.save({ snapshot: { data: next, makeups: emptyMakeups }, setup })
      if (saved) setData(next)
      return saved === true
    }}
    onInvoiceBooking={async (next, invoice) => {
      const saved = await writer.current?.save({ snapshot: { data: next, makeups: emptyMakeups }, setup }, invoice)
      if (saved) setData(next)
      return saved === true
    }}
    onApply={apply}
    onSetup={updateSetup}
    onEnroll={() => router.push(enrollmentListPath)}
    onExit={exit}
  />
    {canManageMakeups && makeup && <Modal isOpen size="wide" layout="content" onClose={closeMakeups} ariaLabel="Makeups">
      <ModalHeader title="Makeups" onClose={closeMakeups} />
      <ModalBody><PrivateMakeups view="staff" tenant={tenant.current} enrollment={makeup.enrollment}
        onChanged={makeupChanged} /></ModalBody>
    </Modal>}
    <SchedulingConsequenceModal
      state={pendingConsequence?.modal ?? null}
      busy={pendingConsequence?.busy ?? false}
      error={pendingConsequence?.error ?? ''}
      onConfirm={() => { void pendingConsequence?.onConfirm() }}
      onCancel={() => { void pendingConsequence?.onCancel() }}
    />
  </>
}

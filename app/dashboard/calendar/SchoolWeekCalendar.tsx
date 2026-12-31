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

const emptyMakeups: MakeupPreviewState = { items: [], absences: [] }

function inferInitiator(reason?: string): ChangeInitiator {
  const text = (reason || '').toLowerCase()
  if (text.includes('teacher') || text.includes('instructor')) return 'teacher'
  if (text.includes('school') || text.includes('holiday') || text.includes('closure') || text.includes('weather')) return 'school'
  return 'family'
}

function fallbackConsequencePreview(
  kind: 'cancel_lesson' | 'reschedule_one_time',
  initiator: ChangeInitiator,
  setup: Record<string, SetupRecord[]> | null,
  isBookedMakeup: boolean,
): SchedulingConsequencePreview {
  const raw = setup?.policies?.[0]?.values
  const noticeHours = Number.parseInt(String(raw?.notice || '').replace(/[^0-9]/g, ''), 10) || 24
  const expiryMonths = Number.parseInt(String(raw?.expiry || '').replace(/[^0-9]/g, ''), 10) || 6
  const policySource = raw ? 'policy' : 'default'
  if (kind === 'reschedule_one_time') {
    return {
      kind,
      initiator,
      scope: 'occurrence',
      canConfirm: true,
      requiresReview: false,
      reviewReasons: [],
      makeup: {
        action: 'preserve',
        delta: 0,
        availableBefore: 0,
        availableAfter: 0,
        bookedBefore: isBookedMakeup ? 1 : 0,
        bookedAfter: isBookedMakeup ? 1 : 0,
        noticeHours,
        timely: null,
        expiryMonths,
        policySource,
        summary: isBookedMakeup
          ? 'Keeps the existing makeup credit reserved on the new time without minting a second credit.'
          : 'Rescheduling preserves the lesson and leaves makeup credits unchanged.',
      },
      financial: {
        adjustmentKind: 'none',
        balanceDeltaCents: 0,
        additionalChargeCents: 0,
        waiveCents: 0,
        accountCreditCents: 0,
        refundReviewCents: 0,
        outstandingBeforeCents: 0,
        outstandingAfterCents: 0,
        subscriptionMigration: false,
        summary: 'One-time move has no billing charge.',
      },
      headlines: ['One-time move has no billing charge.'],
      fingerprint: '0'.repeat(64),
    }
  }
  const teacherOrSchool = initiator === 'teacher' || initiator === 'school'
  return {
    kind,
    initiator,
    scope: 'occurrence',
    canConfirm: true,
    requiresReview: false,
    reviewReasons: [],
    makeup: {
      action: teacherOrSchool ? 'issue' : 'none',
      delta: teacherOrSchool ? 1 : 0,
      availableBefore: 0,
      availableAfter: teacherOrSchool ? 1 : 0,
      bookedBefore: 0,
      bookedAfter: 0,
      noticeHours,
      timely: null,
      expiryMonths,
      policySource,
      summary: teacherOrSchool
        ? `${initiator === 'teacher' ? 'Teacher' : 'School'} cancellation protects the family and issues 1 makeup credit.`
        : `School policy applies ${noticeHours} hours notice for makeup credit eligibility.`,
    },
    financial: {
      adjustmentKind: 'none',
      balanceDeltaCents: 0,
      additionalChargeCents: 0,
      waiveCents: 0,
      accountCreditCents: 0,
      refundReviewCents: 0,
      outstandingBeforeCents: 0,
      outstandingAfterCents: 0,
      subscriptionMigration: false,
      summary: 'Tuition invoice is unchanged; lesson makeup policy handles missed lessons.',
    },
    headlines: ['Tuition invoice is unchanged.'],
    fingerprint: '0'.repeat(64),
  }
}

/** The school's own week. No sample rows; nothing is fabricated when data is absent. */
export default function SchoolWeekCalendar() {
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
    reason?: string
  }): Promise<string | null> => {
    const occurrence = externalOccurrences.find(item => item.id === input.occurrenceId)
    if (!occurrence) return 'That lesson is no longer on the calendar. Reload the page.'
    if (!occurrence.seriesId || occurrence.seriesRevision === undefined) return 'This lesson cannot be changed here yet.'
    const teacherId = input.teacher
      ? externalOccurrences.find(item => item.teacherName === input.teacher)?.teacherId
      : occurrence.teacherId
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

      const kind = input.status === 'cancelled' ? 'cancel_lesson' : 'reschedule_one_time'
      const initiator = input.status === 'cancelled' ? inferInitiator(reason) : 'staff'
      const studentId = occurrence.studentIds?.[0]
      const accountId = studentId
        ? data?.accounts?.find(acc => acc.studentIds.includes(studentId))?.id
        : undefined

      let serverPreview: (SchedulingConsequencePreview & { proposalId?: string }) | null = null
      if (accountId) {
        const consequenceRes = await postConsequence({
          action: 'preview',
          proposal: {
            kind,
            initiator,
            scope: 'occurrence',
            accountId,
            studentId,
            enrollmentId: occurrence.enrollmentId,
            seriesId: occurrence.seriesId,
            occurrenceId: occurrence.id,
            originalWallStart,
            proposedWallStart: wallStart,
            currentDurationMinutes: durationMinutes,
            reason,
          },
        })
        if (consequenceRes.ok && consequenceRes.data?.preview) {
          serverPreview = consequenceRes.data.preview as SchedulingConsequencePreview & { proposalId?: string }
        }
      }

      const previewToShow: SchedulingConsequencePreview & { proposalId?: string } =
        serverPreview ?? fallbackConsequencePreview(kind, initiator, setup, occurrence.privateMakeup === true)
      const arrangementSummary = input.status === 'cancelled'
        ? `Cancel ${occurrence.title} on ${occurrence.date} at ${occurrence.start} (${reason}).`
        : `Move ${occurrence.title} from ${occurrence.date} at ${occurrence.start} to ${input.date || occurrence.date} at ${input.time || occurrence.start}.`

      return await new Promise<string | null>(resolve => {
        const commitRequestId = crypto.randomUUID()
        const handleCancel = async () => {
          setPendingConsequence(current => (current ? { ...current, busy: true, error: '' } : null))
          if (serverPreview?.proposalId && serverPreview.fingerprint) {
            await postConsequence({
              action: 'commit',
              decision: 'declined',
              requestId: crypto.randomUUID(),
              proposalId: serverPreview.proposalId,
              fingerprint: serverPreview.fingerprint,
            }).catch(() => null)
          }
          setPendingConsequence(null)
          resolve('Change cancelled; nothing moved.')
        }

        const handleConfirm = async () => {
          setPendingConsequence(current => (current ? { ...current, busy: true, error: '' } : null))
          try {
            if (serverPreview?.proposalId && serverPreview.fingerprint) {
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
            } else {
              const applied = await postCorrection(input.status === 'cancelled' ? 'cancel' : 'apply', calendarPreview.data?.fingerprint)
              if (!applied.ok) {
                setPendingConsequence(current => (current ? { ...current, busy: false, error: applied.data?.error || 'The change could not be saved.' } : null))
                return
              }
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
            title: input.status === 'cancelled' ? 'Review cancellation consequences' : 'Review reschedule consequences',
            arrangementSummary,
            preview: previewToShow,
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
  }, [data?.accounts, externalOccurrences, reloadOccurrences, setup])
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

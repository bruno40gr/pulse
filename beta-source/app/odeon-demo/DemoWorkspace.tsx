'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import EventExplorer, { type BetaWorkflowCompletion } from '@/beta-source/app/content-studio-prototype/event-explorer/EventExplorer'
import AcademyCalendar from '@/beta-source/app/odeon-demo/AcademyCalendar'
import TeacherExperience from '@/beta-source/app/odeon-demo/TeacherExperience'
import { academyRescheduleAvailability } from '@/beta-source/lib/academy-reschedule-availability'
import { betaPreviewToday, betaShiftDate, betaCalendarOccurrences, betaNextWeekday, betaMinutes } from '@/beta-source/lib/beta-academy-calendar'
import { projectBetaBandMembership } from '@/beta-source/lib/beta-workflow-projection'
import { betaAcademyTeachers, betaTeachingLoad } from '@/beta-source/lib/beta-academy-schedule'
import { betaScreen, betaWorkflowScreens, type BetaWorkflowScreen } from '@/beta-source/lib/beta-workspace-navigation'
import { betaEnrollmentPeople } from '@/beta-source/lib/academy-beta-people'
import { usePortalQueue } from '@/beta-source/lib/usePortalQueue'
import DashboardShell from '@/beta-source/app/dashboard/DashboardShell'
import ContactsPage, { type Contact } from '@/app/dashboard/contacts/page'
import { ContactPrototypeContext, ContactSampleContext } from '@/components/contacts/ContactPrototypeContext'
import StaffView from '@/beta-source/app/dashboard/staff/StaffView'
import StudentWorkspaceV3 from '@/beta-source/app/content-studio-prototype/students/StudentWorkspaceV3'
import EmailTemplateSettings from '@/components/settings/EmailTemplateSettings'
import { getActiveTenantId } from '@/lib/tenant'
import SchoolSetup from '@/beta-source/app/content-studio-prototype/school-setup/SchoolSetup'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { createDemoWorkspace } from '@/beta-source/lib/odeon-demo-workspace'
import { upgradeAcademyModel } from '@/beta-source/lib/academy-model-upgrade'
import { upgradeDemoDensity } from '@/beta-source/lib/odeon-demo-upgrade'
import { upgradeDemoRoomNames } from '@/beta-source/lib/odeon-demo-rooms'
import { demoBandGroups } from '@/beta-source/lib/academy-demo-groups'
import { createDemoSetup, upgradeDemoBookingSetup } from '@/beta-source/lib/odeon-demo-setup'
import { withPackagedOfferings } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { previewContacts, type FamilyPreviewData } from '@/beta-source/lib/academy-family-preview'
import type { MakeupPreviewState } from '@/beta-source/lib/academy-makeup-preview'
import { expandPreviewCalendar } from '@/beta-source/lib/academy-makeup-preview'
import StaffSlidePanel, { type StaffMember } from '@/beta-source/components/contacts/StaffSlidePanel'
import { colors, spacing } from '@/beta-source/lib/tokens'
import { createCalendarEnrollment, saveCalendarEnrollment, matchingSubscriptions } from '@/beta-source/lib/academy-calendar-enrollment'
import { calendarEnrollmentAvailability, completeCalendarEnrollment, configuredBlocks, type CalendarBooking } from '@/beta-source/lib/academy-calendar-booking'
import { CalendarEnrollmentContext } from '@/beta-source/app/odeon-demo/CalendarEnrollmentContext'
import BookingFlow from './BookingFlow'
import CalendarStatesPreview from './CalendarStatesPreview'
import type { BookingPrefill } from './CalendarBookingModal'
import { loadNativeSchedule, nativeScheduleSnapshot, projectNativeSchedule, saveNativeRecurringSchedule } from '@/beta-source/lib/academy-native-schedule'
import { newWorkflowDraft } from '@/beta-source/lib/academy-workflow-drafts'
import { saveCalendarBooking } from '@/beta-source/lib/academy-calendar-booking'

import { academyWorkspaceKey, AcademyWorkspaceConflict, loadLocalAcademyWorkspace, saveLocalAcademyWorkspace, validAcademyWorkspace, readAcademyWorkspaceResponse } from '@/beta-source/lib/academy-workspace-storage'
import { Notice } from '@/components/ui/Notice'
import { createAcademyWorkspaceWriter } from '@/beta-source/lib/academy-workspace-writer'
import { createAcademyWorkspaceProjection } from '@/beta-source/lib/academy-workspace-projection'
import { createSchoolOnboardingWorkspace } from '@/beta-source/lib/academy-workspace-initialization'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Button } from '@/components/ui/Button'
export default function DemoWorkspace({ onboarding = false, bandReview, account = false }: { account?: boolean; onboarding?: boolean; bandReview?: import('@/lib/band-review-data').BandReviewData }) {
  const params = useSearchParams()
  const router = useRouter()
  const [queue, updateQueue] = usePortalQueue()
  const [workflowIntent, setWorkflowIntent] = useState<{ id: string; kind: 'enrollment' | 'opportunity' | 'group'; ids: string[] } | null>(null)
  const [snapshot, setSnapshot] = useState(createDemoWorkspace)
  const [setup, setSetup] = useState(createDemoSetup)
  const [ready, setReady] = useState(false)
  const [staffId, setStaffId] = useState<string | null>(null)
  const [bookingEntry, setBookingEntry] = useState<BookingPrefill | null>(null)
  const tenant = params.get('tenant') || ''
  // The dashboard settings page renders this editor without a tenant parameter;
  // the API resolves the signed-in member's school in that case.
  const accountWorkspace = Boolean(tenant) || account
  const accountOnboarding = onboarding || params.get('screen') === 'setup'
  const liveStaff = Boolean(tenant && params.get('screen') === 'staff')
  useEffect(() => {
    if (!liveStaff) return
    const person = params.get('person')
    router.replace(`/dashboard/staff${person ? `?person=${encodeURIComponent(person)}` : ''}`)
  }, [liveStaff, params, router])
  const [storageError, setStorageError] = useState('')
  const blockedSave = useRef(false)
  const localSavedState = useRef<string | null>(null)
  const loadedAccount = useRef<string | null | undefined>(undefined)
  const accountWriter = useRef<ReturnType<typeof createAcademyWorkspaceWriter> | null>(null)
  const [saveStatus, setSaveStatus] = useState('')
  useEffect(() => {
    let cancelled = false
    loadedAccount.current = undefined
    accountWriter.current?.dispose()
    accountWriter.current = null
    if (liveStaff) return
    blockedSave.current = false
    setReady(false)
    setStorageError('')
    setSaveStatus('')
    const load = async () => {
      try {
        if (accountWorkspace) {
          const response = await fetch(`/api/academy/workspace${tenant ? `?tenant=${encodeURIComponent(tenant)}` : ''}`, { cache: 'no-store' })
          const result = await readAcademyWorkspaceResponse(response)
          if (!response.ok) throw new Error(result.error || 'School workspace could not be loaded.')
          // An absent account starts in the actual onboarding editor. Only its
          // existing save actions create configuration; opening performs no write.
          const initial = result.state === null && result.revision === 0 && accountOnboarding
            ? createSchoolOnboardingWorkspace() : result.state
          if (!validAcademyWorkspace(initial) || initial.snapshot.data.demoSchool) throw new Error('No live school workspace has been provisioned. Sample records will not be imported.')
          if (cancelled) return
          const projection = createAcademyWorkspaceProjection(initial)
          // Account snapshots carry presentation/billing context, not authority to
          // replace native occurrences. Refresh before exposing any editor.
          let nativeData = projection.state.snapshot.data
          for (const student of accountOnboarding || process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR !== 'true' ? [] : nativeData.students) for (const enrollment of student.enrollments) {
            nativeData = projectNativeSchedule(nativeData, await loadNativeSchedule(tenant, enrollment.id))
          }
          if (cancelled) return
          accountWriter.current = createAcademyWorkspaceWriter({
            tenant, revision: result.revision, state: initial, request: fetch,
            prepareState: current => projection.persist({ ...current, snapshot: {
              ...current.snapshot,
              data: nativeScheduleSnapshot(initial.snapshot.data, current.snapshot.data),
            } }),
            onSaved: state => { projection.acknowledge(state); setStorageError('') },
            onStatus: setSaveStatus,
            onError: (error, retryable) => { blockedSave.current = !retryable; setStorageError(error.message) },
          })
          setSnapshot({ ...projection.state.snapshot, data: nativeData })
          setSetup(projection.state.setup)
        } else {
          const parsed = loadLocalAcademyWorkspace(localStorage, sessionStorage)
          localSavedState.current = localStorage.getItem(academyWorkspaceKey)
          if (parsed) {
            if (!parsed.snapshot.data.demoSchool) throw new Error('Live records cannot be loaded into the sample school.')
            const upgraded = upgradeDemoDensity({ ...parsed.snapshot, data: upgradeAcademyModel(parsed.snapshot.data) }, parsed.setup, createDemoWorkspace(), createDemoSetup())
            if (cancelled) return
            const renamed = upgradeDemoRoomNames(upgraded.snapshot, upgradeDemoBookingSetup(upgraded.setup))
            setSnapshot(renamed.snapshot)
            setSetup(withPackagedOfferings(renamed.setup))
          }
        }
      } catch (error) {
        if (cancelled) return
        blockedSave.current = true
        setStorageError((error as Error).message)
      }
      if (!cancelled) { loadedAccount.current = tenant; setReady(true) }
    }
    void load()
    return () => { cancelled = true; accountWriter.current?.dispose(); accountWriter.current = null; loadedAccount.current = undefined }
  }, [tenant, liveStaff, accountOnboarding, account])
  useEffect(() => {
    if (!ready || liveStaff || blockedSave.current || loadedAccount.current !== tenant) return
    const state = { snapshot, setup }
    if (!accountWorkspace) {
      try {
        localSavedState.current = saveLocalAcademyWorkspace(localStorage, state, localSavedState.current)
        setStorageError(''); setSaveStatus('')
      } catch (error) {
        if (error instanceof AcademyWorkspaceConflict) {
          blockedSave.current = true
          setStorageError(error.message)
        } else {
          // Keep the editor mounted and retry on its next existing save action.
          setStorageError('Browser storage is unavailable or full. Changes are not saved. Keep this page open and free browser storage before reloading.')
        }
      }
      return
    }
    void accountWriter.current?.enqueue(state)
  }, [snapshot, setup, ready, tenant, liveStaff, accountWorkspace])
  const onChange = useCallback((data: FamilyPreviewData, makeups: MakeupPreviewState) => setSnapshot({ data, makeups }), [])
  const onSetup = useCallback((data: Record<string, SetupRecord[]>) => setSetup(data), [])
  const saveSetup = useCallback(async (data: Record<string, SetupRecord[]>) => {
    if (!ready || blockedSave.current || loadedAccount.current !== tenant) return false
    const state = { snapshot, setup: data }
    if (accountWorkspace) return accountWriter.current ? accountWriter.current.save(state) : false
    try {
      localSavedState.current = saveLocalAcademyWorkspace(localStorage, state, localSavedState.current)
      setStorageError(''); setSaveStatus('')
      return true
    } catch (error) {
      if (error instanceof AcademyWorkspaceConflict) blockedSave.current = true
      setStorageError(error instanceof AcademyWorkspaceConflict ? error.message : 'Browser storage is unavailable or full. Changes are not saved. Keep this page open and free browser storage before reloading.')
      return false
    }
  }, [ready, snapshot, tenant, accountWorkspace])
  const parent = params.get('view') === 'parent', staff = params.get('screen') === 'staff'
  const screen = betaScreen(params.get('screen'), params.get('view'))
  // Prototype comparison of calendar cell states; not part of the calendar itself.
  const statesPreview = params.get('screen') === 'states'
  const workflow = betaWorkflowScreens.includes(screen as BetaWorkflowScreen)
  const calendar = screen === 'calendar'
  useEffect(() => {
    if (!ready) return
    const people = betaEnrollmentPeople(snapshot.data)
    updateQueue(current => {
      const ids = new Set(people.map(person => person.id))
      const upgradeGroups = (current.demoDatasetVersion || 0) < (snapshot.data.datasetVersion || 0)
      const groupIds = new Set(current.academy.groups.map(group => group.id))
      const groups = upgradeGroups ? [...current.academy.groups, ...demoBandGroups(snapshot.data).filter(group => !groupIds.has(group.id))] : current.academy.groups
      const merged = [...people.map(person => {
        const existing = current.state.people.find(item => item.id === person.id)
        return existing ? { ...existing, ...person } : person
      }), ...current.state.people.filter(person => !ids.has(person.id))]
      return !upgradeGroups && JSON.stringify(merged) === JSON.stringify(current.state.people) ? current : { ...current, demoDatasetVersion: snapshot.data.datasetVersion, academy: { ...current.academy, groups }, state: { ...current.state, people: merged } }
    })
  }, [ready, snapshot.data, updateQueue])
  const beginWorkflow = useCallback((kind: 'enrollment' | 'opportunity' | 'group', ids: string[]) => {
    const students = [...new Set(ids.flatMap(id => {
      const account = snapshot.data.accounts.find(item => item.holderId === id)
      return account ? account.studentIds : [id]
    }))]
    setWorkflowIntent({ id: crypto.randomUUID(), kind, ids: students })
    const next = new URLSearchParams(params.toString())
    next.delete('view'); next.set('screen', kind === 'opportunity' ? 'opportunities' : 'book')
    router.push(`/odeon-demo?${next}`)
  }, [snapshot.data, params, router])
  const clearIntent = useCallback(() => setWorkflowIntent(null), [])
  // Staff shares School Setup's teacher records so both views describe the same team.
  const sampleStaff = useMemo(() => setup.teachers.map(record => {
    const [first, ...rest] = (record.values.name || '').split(' ')
    return { id: record.id, person_id: record.id, first_name: first || '', last_name: rest.join(' '), email: record.values.email || '', phone: record.values.phone || '', is_active: true }
  }), [setup])
  const teacherIdForName = useCallback((name: string) => setup.teachers.find(record => record.values.name === name)?.id, [setup])
  const academyTeachers = useMemo(() => betaAcademyTeachers(setup), [setup])
  const staffDetail = useMemo((): StaffMember | undefined => {
    const teacher = setup.teachers.find(item => item.id === staffId)
    if (!teacher) return undefined
    const name = teacher.values.name || ''
    return { ...sampleStaff.find(item => item.id === teacher.id)!, role: 'teacher', date_of_birth: null, students: snapshot.data.students.flatMap(student => student.enrollments.filter(enrollment => enrollment.teacherId ? enrollment.teacherId === teacher.id : enrollment.teacher === name).map(enrollment => ({ enrollment_id: enrollment.id, student_id: student.id, person_id: student.id, name: `${student.firstName} ${student.lastName}`, phone: student.phone, email: student.email, client_status: 'Member', last_attended: '2026-10-31', instrument: enrollment.program, service_type: enrollment.service, lesson_day: enrollment.day, lesson_time: enrollment.time }))) }
  }, [setup, staffId, snapshot.data, sampleStaff])
  // Teaching already booked, so scheduling never offers a busy staff member.
  const teachingLoad = useMemo(() => {
    const expanded = expandPreviewCalendar(snapshot.data, betaShiftDate(betaPreviewToday, 84))
    return betaTeachingLoad(expanded.students, expanded.lessons.filter(lesson => lesson.date >= betaPreviewToday))
  }, [snapshot.data])
  // A finished workflow becomes a real record in the family's own Beta data.
  const onWorkflowCompleted = useCallback((completion: BetaWorkflowCompletion) => {
    if (completion.kind === 'enrollment') {
      const context = { data: snapshot.data, setup, groups: queue.academy.groups, occurrences: [] }
      const data = completeCalendarEnrollment(context, completion.record.data.draft, `beta:${completion.record.id}`, queue.state.events)
      setSnapshot(current => ({ ...current, data }))
      return
    }
    setSnapshot(current => {
      try {
        const band = completion.band
        const account = current.data.accounts.find(item => item.studentIds.includes(completion.record.studentId))
        // The band's own weekly schedule becomes the enrollment series, so Calendar and Contacts read one record.
        const bandStart = band?.dailySchedule?.days?.length ? betaNextWeekday(band.dailySchedule.days[0], betaPreviewToday) : undefined
        const bandDuration = band?.dailySchedule ? betaMinutes(band.dailySchedule.to) - betaMinutes(band.dailySchedule.from) : undefined
        return { ...current, data: projectBetaBandMembership(current.data, { enrollmentId: `beta:band:${completion.record.id}`, studentId: completion.record.studentId, payerId: account?.holderId || '', paymentMethod: completion.record.paymentMethod === 'demo_card' ? 'Demo Visa ···· 4242' : 'Add payment later', amountMinor: Math.round(Number(completion.record.monthlyPrice || 0) * 100), paid: completion.record.paymentStatus === 'succeeded', bandName: band?.name || 'Band program', teacher: band?.leader || 'Staff team', teacherId: teacherIdForName(band?.leader || ''), seriesId: band?.id, time: band?.dailySchedule?.from, duration: bandDuration, start: bandStart }) }
      } catch { return current }
    })
  }, [teacherIdForName, queue.academy.groups, queue.state.events, snapshot.data, setup])
  const [enrollmentFocused, setEnrollmentFocused] = useState(false)
  const enrollmentAvailability = useMemo(() => calendarEnrollmentAvailability({ data: snapshot.data, setup, groups: queue.academy.groups, occurrences: [] }, queue.state.events), [snapshot.data, setup, queue.academy.groups, queue.state.events])
  if (!ready || liveStaff || loadedAccount.current !== tenant) return <LoadingSkeleton label="Loading school workspace" />
  // The picker and the calendar must answer from the same commitments: the
  // calendar draws bookings, blocks and enrollments, so the picker receives the
  // same occurrences for the reviewed eight-week window instead of an empty list.
  const bookingOccurrences = useMemo(() => {
    const dates = Array.from({ length: 56 }, (_, index) => betaShiftDate(betaPreviewToday, index))
    return betaCalendarOccurrences({
      ...snapshot.data,
      calendarBookings: [...(snapshot.data.calendarBookings || []), ...configuredBlocks(setup)],
    }, queue.academy.groups, queue.state.events, dates)
  }, [snapshot.data, setup, queue.academy.groups, queue.state.events])
  const bookingContext = { data: snapshot.data, setup, groups: queue.academy.groups, occurrences: bookingOccurrences }
  const startCalendarEnrollment = (proposal: CalendarBooking, action: 'staff' | 'send') => {
    const expanded = expandPreviewCalendar(snapshot.data, proposal.date)
    const result = createCalendarEnrollment(queue, { ...bookingContext, data: expanded, occurrences: betaCalendarOccurrences(expanded, queue.academy.groups, queue.state.events, [proposal.date]) }, proposal, action === 'send')
    updateQueue(() => result.queue)
    if (action === 'staff') { const next = new URLSearchParams(params.toString()); next.delete('view'); next.set('screen', 'book'); next.set('draft', result.id); router.push(`/odeon-demo?${next}`) }
  }
  const enrollmentAdapter = {
    services: setup.services,
    openBooking: (initial?: BookingPrefill) => setBookingEntry(initial || { date: betaPreviewToday, time: '15:00', duration: 30 }),
    rescheduleAvailability: academyRescheduleAvailability({ setup, groups: queue.academy.groups, events: queue.state.events }),
    teachers: academyTeachers,
    availability: enrollmentAvailability,
    save: (record: import('@/beta-source/lib/academy-enrollment-drafts').EnrollmentDraftRecord, complete: boolean, actor: 'staff' | 'family', accountId?: string) => {
      const stored = queue.drafts.find(item => item.id === record.id)
      const acknowledged = stored?.kind === 'enrollment' ? stored.data.calendarRequest?.acknowledgedSubscriptionIds || [] : []
      const needsReview = complete && actor === 'staff' && record.draft.lessons.some(lesson => matchingSubscriptions(snapshot.data, lesson.studentId || record.draft.student?.id || '', lesson.serviceId || '', lesson.instrument).some(item => !acknowledged.includes(item.id)))
      if (needsReview && !window.confirm('A matching subscription was created elsewhere. This student already has an active subscription for this lesson type. Do you want to start a new subscription?')) throw new Error('Canceled. Review the matching subscription before completing this request.')
      const result = saveCalendarEnrollment(queue, bookingContext, record, complete, actor, accountId, needsReview)
      updateQueue(() => result.queue)
      if (complete) setSnapshot(current => ({ ...current, data: result.data }))
    },
  }
  // Failed initial loads must not mount a sample school. Once loaded, a failed
  // account save must not unmount the editor and destroy its unsaved draft.
  if (accountWorkspace && storageError && !accountWriter.current) return <Notice variant="error"><p>{storageError}</p><p>No changes have been written to the school account. Your saved browser workspace has not been cleared.</p><a href="/dashboard/staff">Return to school staff</a></Notice>
  if (onboarding || screen === 'setup') return <>{storageError && <Notice variant="error">{storageError}</Notice>}<SchoolSetup key={tenant || 'sample'} persistenceStatus={accountWorkspace ? saveStatus : undefined} emailTemplates={onboarding ? <EmailTemplateSettings tenantId={tenant || getActiveTenantId()} /> : undefined} bookingContext={bookingContext} demo configuredData={setup} onConfiguredChange={onSetup} onSaveConfigured={saveSetup} /></>
  return <CalendarEnrollmentContext.Provider value={enrollmentAdapter}><DashboardShell sample sampleScreen={screen} hideNavigation={parent || (workflow && enrollmentFocused)}>
    {!parent && screen !== 'teacher' && <div style={{ padding: '6px 24px', background: colors.surfaceMuted, color: colors.textSecondary, fontSize: 12 }}>{bandReview
      ? 'Private local band review · Read only · No bookings or imports'
      : tenant
      ? 'School account · Changes are shared with every staff member of this school'
      : 'Beta · Sample data · Fictional records only · No real payments or messages · Saved on this browser · Not shared with other testers'}</div>}
    {storageError && <Notice variant="error">{storageError}</Notice>}
    {saveStatus && <span role="status" style={{ padding: '0 24px', fontSize: 12 }}>{saveStatus}</span>}
    {parent && params.get('impersonateReturn') && <div role="status" style={{ padding: '10px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap', background: colors.cream }}><span>Impersonating {snapshot.data.accounts.find(account => account.id === params.get('account'))?.holderName || 'parent'} · Sample parent portal</span><Button size="sm" variant="secondary" onClick={() => {
      const target = params.get('impersonateReturn') || ''
      window.location.assign(target.startsWith('/odeon-demo?') ? target : '/odeon-demo')
    }}>Exit impersonation</Button></div>}
    {statesPreview ? <CalendarStatesPreview /> : screen === 'teacher' ? <TeacherExperience data={snapshot.data} groups={queue.academy.groups} events={queue.state.events} setup={setup} today={betaPreviewToday} onSetup={setSetup} sample={!tenant} /> : calendar ? <AcademyCalendar
    data={snapshot.data}
    onSetup={onSetup}
    onEnroll={startCalendarEnrollment}
    initialReschedule={params.get('reschedule') || undefined}
    siblingRequest={params.getAll('sibling').join(',')}
    rescheduleAccount={params.get('account') || undefined}
    initialScope={(() => { const raw = params.get('scope') || ''; const cut = raw.indexOf(':'); const kind = cut > 0 ? raw.slice(0, cut) : ''; const id = cut > 0 ? raw.slice(cut + 1) : ''; return (kind === 'student' || kind === 'family') && id ? { kind: kind as 'student' | 'family', id } : undefined })()}
    makeups={snapshot.makeups}
    onDemoChange={onChange}
    groups={queue.academy.groups}
    events={queue.state.events}
    load={teachingLoad}
    setup={setup}
    today={betaPreviewToday}
    onExit={() => { const next = new URLSearchParams(params.toString()); next.delete('screen'); router.push(`/odeon-demo?${next}`) }}
    onApply={change => setSnapshot(current => ({ ...current, data: change(current.data) }))}
  /> : workflow ? <EventExplorer key={`book:${params.get('draft') || ''}`} bookingContext={bookingContext} embedded bandReview={bandReview} samplePerformance={!tenant && snapshot.data.demoSchool === true} initialScreen={screen as BetaWorkflowScreen} configuredData={setup} onConfiguredChange={onSetup} intent={workflowIntent} onIntentHandled={clearIntent} onWorkflowCompleted={onWorkflowCompleted} onEnrollmentFocus={setEnrollmentFocused} teachingLoad={teachingLoad} /> : staff ? <>
      <StaffView sampleStaff={sampleStaff} onOpenSample={setStaffId} />
      {staffDetail && <StaffSlidePanel staffId={staffDetail.id} sampleStaff={staffDetail} onClose={() => setStaffId(null)} onViewStudent={id => { const account = snapshot.data.accounts.find(item => item.studentIds.includes(id)); if (account) window.location.href = `/odeon-demo?view=quick&account=${encodeURIComponent(account.id)}&student=${encodeURIComponent(id)}` }} />}
    </> : <StudentWorkspaceV3 key={parent ? params.get('account') || 'parent' : 'staff'} initialData={snapshot.data} initialMakeups={snapshot.makeups} onDemoChange={onChange} onSaveRecurringSchedule={tenant ? change => saveNativeRecurringSchedule(tenant, snapshot.data, change) : undefined} renderContacts={({ data, onOpen }) => <SampleContacts data={data} onOpen={onOpen} onWorkflow={beginWorkflow} />} />}
    {bookingEntry && <BookingFlow initial={bookingEntry} context={bookingContext}
      onClose={() => setBookingEntry(null)}
      onSaveBooking={draft => {
        try {
          const data = saveCalendarBooking(bookingContext, draft)
          if (draft.kind === 'block') onSetup({ ...setup, resourceBlocks: [...(setup.resourceBlocks || []), { id: draft.id, values: { name: draft.title, booking: JSON.stringify(draft) } }] })
          else setSnapshot(current => ({ ...current, data }))
          setBookingEntry(null)
          return null
        } catch (cause) { return cause instanceof Error ? cause.message : 'Unable to save booking.' }
      }}
      onStartEnrollment={(proposal, single) => {
        try {
          const next = new URLSearchParams(params.toString())
          next.delete('view'); next.set('screen', 'book')
          if (proposal) {
            const expanded = expandPreviewCalendar(snapshot.data, proposal.date)
            const result = createCalendarEnrollment(queue, { ...bookingContext, data: expanded, occurrences: betaCalendarOccurrences(expanded, queue.academy.groups, queue.state.events, [proposal.date]) }, proposal, false)
            updateQueue(() => result.queue)
            next.set('draft', result.id)
          } else {
            // Nothing was preselected, so the full enrollment screen collects who and what.
            const workflow = newWorkflowDraft('enrollment', queue.academy)
            if (workflow.kind !== 'enrollment') return 'Enrollment unavailable.'
            const frequency = single ? 'À-la-carte' as const : 'Monthly subscription' as const
            workflow.data = { ...workflow.data, entryLesson: { frequency }, draft: { ...workflow.data.draft, lessons: workflow.data.draft.lessons.map(lesson => ({ ...lesson, frequency })) } }
            updateQueue(current => ({ ...current, drafts: [...current.drafts, workflow] }))
            next.set('draft', workflow.id)
          }
          setBookingEntry(null)
          router.push(`/odeon-demo?${next}`)
          return null
        } catch (cause) { return cause instanceof Error ? cause.message : 'Unable to start enrollment.' }
      }}
    />}
  </DashboardShell></CalendarEnrollmentContext.Provider>
}

/** Published Contacts rows carry the account link the live table groups families by. */
type SandboxContact = Contact & {
  account_id: string | null
  account_holder_person_id: string | null
  account_holders: { person_id: string; name: string | null; phone: string | null; email: string | null; relationship: string | null; is_primary: boolean }[]
  is_student: boolean
  student_id: string | null
}

function SampleContacts({ data, onOpen, onWorkflow }: { data: FamilyPreviewData; onOpen: (accountId: string, studentId?: string) => void; onWorkflow: (kind: 'enrollment' | 'opportunity' | 'group', ids: string[]) => void }) {
  const contacts = useMemo((): SandboxContact[] => previewContacts(data).map(contact => {
    const student = data.students.find(item => item.id === contact.id), account = data.accounts.find(item => item.holderId === contact.id || item.studentIds.includes(contact.id))
    const isStudent = Boolean(student) && contact.id !== account?.holderId
    return { id: contact.id, first_name: contact.firstName, last_name: contact.lastName, email: contact.email || null, phone: contact.phone || null, client_status: 'Member', opted_out: false, last_attended: '2026-10-31', notes: null, family_name: account?.name || null, account_holder_name: account?.holderName || null, account_holder_email: account?.email || null, account_holder_phone: '(202) 555-0100', custom_fields: { program: student?.enrollments.map(item => item.program) || [], instructor: student?.enrollments.map(item => item.teacher) || [], service: student?.enrollments.map(item => item.service) || [] }, account_id: account?.id || null, account_holder_person_id: isStudent ? account?.holderId || null : null, account_holders: isStudent && account ? [{ person_id: account.holderId, name: account.holderName, phone: '(202) 555-0100', email: account.email, relationship: 'Parent', is_primary: true }] : [], is_student: isStudent, student_id: isStudent ? contact.id : null }
  }), [data])
  const onOpenContact = useCallback((id: string) => {
    const account = data.accounts.find(item => item.holderId === id || item.studentIds.includes(id))
    if (!account) return false
    onOpen(account.id, id === account.holderId ? undefined : id)
    return true
  }, [data, onOpen])
  return <ContactPrototypeContext.Provider value><ContactSampleContext.Provider value={{ contacts, onOpen: onOpenContact, onEnroll: ids => onWorkflow('enrollment', ids), onCreateOpportunity: ids => onWorkflow('opportunity', ids), onCreateBand: ids => onWorkflow('group', ids) }}><ContactsPage /></ContactSampleContext.Provider></ContactPrototypeContext.Provider>
}
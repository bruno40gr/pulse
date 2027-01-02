'use client'
import { ParentAsk, type AskRead } from './ParentAsk'
import { ParentAttendance } from './ParentAttendance'
import { ParentBilling, type ReviewBilling } from './ParentBilling'
import { SlidePanelTabBar } from '@/components/ui/SlidePanelTabBar'
import { Tabs } from '@/components/ui/Tabs'
import { ParentMoveLesson, changeLesson } from './ParentMoveLesson'
import { ParentBulkLessonChanges } from './ParentBulkLessonChanges'
import type { ParentLessonChanges, ParentLesson } from '@/lib/academy/parent-lesson-client'
import { LessonSelectionToolbar } from '@/components/ui/LessonSelectionToolbar'
import { CheckboxInput } from '@/components/ui/Checkbox'
import { MakeupCreditCard } from '@/components/ui/MakeupCreditCard'
import { LessonCancellationDialog } from '@/components/ui/LessonCancellationDialog'
import type { FamilyMoves } from '@/lib/academy/family-reschedule'
import { ParentLessonChangeRequests } from './ParentLessonChangeRequests'
import type { PortalRecords } from '@/lib/academy/parent-portal-records'
import type { MakeupPreviewState, MakeupSlotResolver, PreviewMakeup } from '@/lib/academy/academy-makeup-preview'
import type { ComponentType, ReactNode } from 'react'
import { shiftDate, weekStart } from '@/lib/academy/academy-enrollment-schedule'
import { familyActionConfirmation, useActionConfirmation } from './useActionConfirmation'
import { ConfirmActionButton } from '@/components/ui/ConfirmActionButton'
import { ArrowLeft, Grid2X2, List, Receipt } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Avatar, FieldValue, Button, DenseSectionPanel, EmptyState, Modal, ModalBody, ModalHeader } from '@/components/academy/ui'
import { BackControl } from '@/components/academy/ui/BackControl'
import { invoiceStatus } from '@/lib/academy/academy-invoice-document'
import { typography, spacing } from '@/lib/academy/tokens'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import { invoiceOutstanding, nextPreviewPaymentDate, type FamilyAction, type FamilyPreviewData, type PreviewAccount } from '@/lib/academy/academy-family-preview'
import { previewMoney, previewStudentName, workspaceInitial, type PreviewNote } from '@/lib/academy/academy-student-preview'
import { InvoiceHistoryFilter, filterInvoiceHistory, type InvoiceHistoryView } from './InvoiceHistoryFilter'
import { InvoiceCard, InvoicePreview } from './InvoicePreview'
import { LessonPreview } from './LessonPreview'
import { InlineWorkspaceContext } from './InlineWorkspaceContext'
import { ContactEditor } from './ContactEditor'
import { previewContacts } from '@/lib/academy/academy-family-preview'
import { WeeklySchedule } from './WeeklySchedule'
import { ParentFamilyGroup } from './ParentFamilyGroup'
import { ParentNotes } from './ParentNotes'
import { parentNoteEntries, unreadParentNoteCount } from '@/lib/academy/parent-note-feed'
import { ControlButton } from '@/components/academy/ui/ControlButton'
import { StudentSelector, PortalHeading, NoLessons, PortalHeader, PortalHome, PortalLesson, PortalStudentPrograms } from './ParentPortalSections'
import type { NoteAttachment } from '@/lib/academy/note-links'
import styles from './ParentPortal.module.css'

type Section = 'home' | 'lessons' | 'billing' | 'payment-methods' | 'notes' | 'makeups'
type ManagementIntent = { kind: 'pay' | 'pay-all' | 'cards'; invoiceId?: string; invoiceIds?: string[] }
type PaymentPanel = ComponentType<{
  data: FamilyPreviewData; account: PreviewAccount; intent: ManagementIntent; payerOptions: {id: string; name: string}[]
  onApply: (action: FamilyAction) => string | null; onClose: () => void; onOpenBillingAccount?: () => void
}>
type Schedule = typeof import('@/lib/academy/academy-makeup-preview')
type Booking = NonNullable<PreviewMakeup['booking']>
type BookingPanel = {
  data: FamilyPreviewData; state: MakeupPreviewState; accountName: string; onBack: () => void
  availableSlots: (date: string) => Booking[]
}
type Preview = Pick<Schedule, 'absenceEligible' | 'expandPreviewCalendar' | 'previewCalendarLessons' | 'makeupPreviewNow' | 'recordPreviewAbsence'> &
  Pick<typeof import('@/lib/academy/academy-parent-portal'), 'applyParentScheduleAction' | 'applyParentPortalAction' | 'parentPortalProjection'> & {
    resolveSlots: MakeupSlotResolver
    cancelFamilyLessons: typeof import('@/lib/academy/family-reschedule').cancelFamilyLessons
    commitFamilyMoves: typeof import('@/lib/academy/family-reschedule').commitFamilyMoves
    FamilyReschedule: ComponentType<{ items: ReturnType<Schedule['previewCalendarLessons']>; data: FamilyPreviewData; state: MakeupPreviewState; accountName: string; week: string; onWeek: (week: string) => void; onBack: () => void; onConfirm: (moves: FamilyMoves) => string | null }>
    ParentEnrollmentQueue: ComponentType<{accountId: string}>
    Cards: PaymentPanel
    PayInvoiceForm: PaymentPanel
    MoveLesson: ComponentType<BookingPanel & { item: ReturnType<Schedule['previewCalendarLessons']>[number]; initialDate: string; onMove: (booking: Booking) => string | null }>
    MakeupWorkspace: ComponentType<BookingPanel & { makeup: PreviewMakeup; sidebar: ReactNode; onBook: (booking: Booking) => string | null }>
  }
type SaveNote = (studentId: string, text: string, id?: string, links?: NoteAttachment[], replyTo?: string) => boolean | Promise<boolean>
export type PreviewProps = {
  data: FamilyPreviewData; account: PreviewAccount; makeups: MakeupPreviewState; notes: Record<string, PreviewNote[]>
  onData: (data: FamilyPreviewData) => void; onMakeups: (state: MakeupPreviewState) => void; onExit: () => void
  embedded?: boolean; onSaveNote: SaveNote
}
type Live = PortalRecords & { askRead?: AskRead; billingTenant?: string; reviewBilling?: ReviewBilling; saveDependent?: (action: FamilyAction) => Promise<string | null>; changes?: ParentLessonChanges; session: ReactNode; booking: ((student: string) => ReactNode) | null; canWriteNotes: boolean; markNoteRead?: (student: string, note: string) => Promise<boolean>; saveContact?: (action: FamilyAction) => Promise<string | null> }
type Props = (PreviewProps & { preview: Preview; live?: never }) | { live: Live; preview?: never; onSaveNote: SaveNote }

/** The main app owns the portal. Only a preview caller provides simulation commands. */
export function ParentPortal(props: Props) {
  const { live, preview, onSaveNote } = props
  const { data, account } = props.live || props
  const embedded = preview && props.embedded
  const makeups: MakeupPreviewState = preview ? props.makeups : { items: [], absences: [] }
  const notes = preview ? props.notes : {}
  const [section, setSection] = useState<Section>(() => {
    const value = new URLSearchParams(window.location.search).get('portal')
    return value === 'makeups' || value === 'notes' || value === 'lessons' || value === 'billing' || value === 'payment-methods' ? value : 'home'
  })
  const [askTarget, setAskTarget] = useState<{ invoice?: string; student?: string }>()
  const [openedHome, setOpenedHome] = useState(section === 'home')
  const contentRef = useRef<HTMLElement>(null)
  const [studentId, setStudentId] = useState('')
  const [lessonLimit, setLessonLimit] = useState(16)
  const [calendarId, setCalendarId] = useState('')
  const [lessonId, setLessonId] = useState<string | null>(null)
  const [makeupId, setMakeupId] = useState<string | null>(null)
  const [invoiceId, setInvoiceId] = useState<string | null>(null)
  const [invoiceView, setInvoiceView] = useState<InvoiceHistoryView>('all')
  const [payment, setPayment] = useState<ManagementIntent | null>(null)
  const { confirm, confirmation } = useActionConfirmation()
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({})
  const [view, setView] = useState<'list' | 'calendar'>(() => new URLSearchParams(window.location.search).get('view') === 'calendar' ? 'calendar' : 'list')
  const [lessonPeriod, setLessonPeriod] = useState<'upcoming' | 'past'>(() => new URLSearchParams(window.location.search).get('history') === 'past' ? 'past' : 'upcoming')
  const [week, setWeek] = useState(weekStart(live ? live.lessons[0]?.date || live.today : preview.makeupPreviewNow.slice(0, 10)))
  const [dateView, setDateView] = useState('all')
  const [rangeStart, setRangeStart] = useState(week)
  const [rangeEnd, setRangeEnd] = useState(shiftDate(week, 20))
  const [checked, setChecked] = useState<string[]>([])
  const [bulk, setBulk] = useState<{ mode: 'move' | 'cancel'; items: ParentLesson[] } | null>(null)
  const [betaBulk, setBetaBulk] = useState<'move' | 'cancel' | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [changesRevision, setChangesRevision] = useState(0)
  const [moveId, setMoveId] = useState<string | null>(null)
  const [cancelMakeupId, setCancelMakeupId] = useState<string | null>(null)
  const [scheduleError, setScheduleError] = useState('')
  const [approvalRequired, setApprovalRequired] = useState(false)
  const visible = live ? live.data : preview.parentPortalProjection(data, account)
  const unreadNotes = live && !live.markNoteRead ? 0 : unreadParentNoteCount(parentNoteEntries(visible.students, notes, Boolean(live)), account.holderId)
  const payers = [{ id: account.holderId, name: account.holderName }]
  const location = { ...workspaceInitial, view: 'parent' as const, accountId: account.id }
  const previewLessons = live ? [] : preview.previewCalendarLessons(visible, makeups.items, location).filter(lesson => `${lesson.date}T${lesson.time}:00-08:00` >= preview.makeupPreviewNow)
  const lessons = live?.lessons ?? previewLessons
  const pastLessons: import('@/lib/academy/parent-portal-records').PastLesson[] | null = live ? live.lessonHistory : visible.lessons.flatMap<import('@/lib/academy/parent-portal-records').PastLesson>(row => {
    if (row.date + 'T' + row.time + ':00-08:00' >= preview.makeupPreviewNow) return []
    const student = visible.students.find(person => person.enrollments.some(enrollment => enrollment.id === row.enrollmentId))
    const enrollment = student?.enrollments.find(item => item.id === row.enrollmentId)
    if (!student || !enrollment) return []
    const status = row.status === 'Cancelled' ? 'Cancelled' : row.attendance === 'Present' || row.attendance === 'No-show' || row.attendance === 'Excused absence' ? row.attendance : 'Not recorded'
    return [{ id: row.id, studentId: student.id, program: enrollment.program, date: row.date, time: row.time, duration: enrollment.duration, teacher: row.teacher || enrollment.teacher, makeup: false, status }]
  })
  const filteredLessons = lessons.filter(lesson => !studentId || lesson.student.id === studentId)
  const today = live ? live.today : preview.makeupPreviewNow.slice(0, 10)
  const horizon = lessons.reduce((last, item) => item.date > last ? item.date : last, today)
  const from = view === 'calendar' || dateView === 'week' ? week : dateView === 'range' ? rangeStart : today
  const through = view === 'calendar' || dateView === 'week' ? shiftDate(week, 6) : dateView === 'range' ? rangeEnd : horizon
  const listedLessons = filteredLessons.filter(item => item.date >= from && item.date <= through)
  const credits = makeups.items.filter(item => visible.students.some(student => student.id === item.studentId && student.enrollments.some(enrollment => enrollment.id === item.enrollmentId)))
  const unused = credits.filter(item => !item.booking)
  const scopedUnused = unused.filter(item => !studentId || item.studentId === studentId)
  const available = live ? live.credits.length : unused.length
  const scopedCredits = live?.credits.filter(item => section === 'home' || !studentId || item.studentId === studentId)
  const totalKnown = !live || live.billingComplete
  const nextPayment = live ? null : nextPreviewPaymentDate(visible, visible.students.map(student => student.id), preview.makeupPreviewNow.slice(0, 10))
  const open = visible.invoices.filter(invoice => invoice.status === 'Open')
  const hasOverdueInvoices = open.some(invoice => live ? invoice.due < live.today : invoiceStatus(invoice) === 'Overdue')
  const balance = open.reduce((total, invoice) => total + invoiceOutstanding(invoice), 0)
  const moving = previewLessons.find(lesson => lesson.id === moveId)
  const cancellingMakeup = previewLessons.find(lesson => lesson.id === cancelMakeupId && lesson.makeup)
  const changeable = live?.changes ? live.lessons : []
  const selectedRows = filteredLessons.filter(item => checked.includes(item.id) && item.status === 'Scheduled')
  const selectedLive = changeable.filter(item => selectedRows.some(row => row.id === item.id) && (item.options?.move || item.options?.cancel))
  const selectedBeta = previewLessons.filter(item => selectedRows.some(row => row.id === item.id))
  const chosenCount = live ? selectedLive.length : selectedBeta.length
  const canBulkMove = chosenCount > 0 && (live ? selectedLive.every(item => item.options?.move && (chosenCount === 1 || item.options.timely)) : selectedBeta.every(item => !item.makeup && preview.absenceEligible(item.date, item.time)))
  const canBulkCancel = chosenCount > 0 && (live ? selectedLive.every(item => item.options?.cancel) : selectedBeta.every(item => item.status === 'Scheduled'))
  const moveLesson = changeable.find(item => item.id === moveId)
  const cancelling = changeable.find(item => item.id === lessonId && item.options?.cancel)
  const calendarLesson = filteredLessons.find(item => item.id === calendarId)
  const selectedLesson = lessons.find(lesson => lesson.id === lessonId)
  const selectedMakeup = unused.find(item => item.id === makeupId)
  const selectedChild = visible.students.find(student => student.id === selectedMakeup?.studentId)
  const selectedInvoice = visible.invoices.find(invoice => invoice.id === invoiceId)
  const homeStudents = live?.children ?? visible.students.map(student => ({ ...student, name: previewStudentName(student), programs: student.enrollments }))
  const holderContact = previewContacts(data).find(person => person.id === account.holderId)
  const holderStudent = homeStudents.find(student => student.id === account.holderId)
  const homeVisible = section === 'home' && !selectedLesson && !selectedInvoice && !moveLesson && !moving && !selectedMakeup


  useEffect(() => {
    const hidden: { element: HTMLElement; inert: boolean }[] = []
    // Standalone preview isolates its background; embedded Beta keeps its shell usable.
    let branch: HTMLElement | null = embedded ? null : document.querySelector('[data-parent-portal]')
    while (branch?.parentElement && branch.parentElement !== document.body) {
      for (const sibling of Array.from(branch.parentElement.children)) {
        if (sibling !== branch && sibling instanceof HTMLElement && !['SCRIPT', 'STYLE', 'LINK'].includes(sibling.tagName)) {
          hidden.push({ element: sibling, inert: sibling.inert }); sibling.inert = true
        }
      }
      branch = branch.parentElement
    }
    const previous = document.body.style.overflow
    if (!embedded) document.body.style.overflow = 'hidden'
    const restore = () => {
      setChecked([]); setBulk(null); setBetaBulk(null); setBulkBusy(false)
      setAskTarget(undefined)
      const value = new URLSearchParams(window.location.search).get('portal')
      const next = value === 'makeups' || value === 'notes' || value === 'lessons' || value === 'billing' || value === 'payment-methods' ? value : 'home'
      if (next === 'home') setOpenedHome(true)
      setSection(next)
      setLessonId(null); setMakeupId(null); setInvoiceId(null); setPayment(null); setMoveId(null); setCancelMakeupId(null); setScheduleError('')
    }
    window.addEventListener('popstate', restore)
    return () => { document.body.style.overflow = previous; hidden.forEach(({ element, inert }) => { element.inert = inert }); window.removeEventListener('popstate', restore) }
  }, [embedded])

  useEffect(() => {
    const heading = Array.from(contentRef.current?.querySelectorAll<HTMLElement>('h1, h2') ?? []).find(item => !item.closest('[hidden]'))
    heading?.setAttribute('tabindex', '-1')
    heading?.focus({ preventScroll: true })
  }, [section, lessonId, makeupId, invoiceId, moveId])

  useEffect(() => {
    if (section !== 'home' || !askTarget?.student) return
    const target = Array.from(contentRef.current?.querySelectorAll<HTMLElement>('[data-dependent-id]') ?? [])
      .find(node => node.dataset.dependentId === askTarget.student)
    if (!target) return
    const frame = requestAnimationFrame(() => {
      target.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [section, askTarget])

  function navigate(next: Section) {
    if (bulkBusy) return
    setChecked([]); setBulk(null); setBetaBulk(null)
    setAskTarget(undefined)
    if (next === 'home') setOpenedHome(true)
    const params = new URLSearchParams(window.location.search)
    params.set('portal', next)
    params.delete('student'); params.delete('enrollment'); params.delete('note')
    if (next !== section || new URLSearchParams(window.location.search).get('portal') === 'account') window.history.pushState({ ...window.history.state }, '', `${window.location.pathname}?${params}`)
    if (next === 'home' || next === 'notes') setStudentId('')
    setApprovalRequired(false); setCalendarId(''); setSection(next); setLessonId(null); setMakeupId(null); setInvoiceId(null); setPayment(null); setMoveId(null); setCancelMakeupId(null); setScheduleError('')
    document.querySelector('[data-parent-portal]')?.scrollTo({ top: 0 })
  }
  function apply(action: FamilyAction): string | null {
    if (live) return 'Unable to save.'
    try { props.onData(preview.applyParentPortalAction(data, account.id, action)); confirm(familyActionConfirmation(action, true)); return null } catch (error) { return error instanceof Error ? error.message : 'Unable to save.' }
  }
  function openLesson(id: string) {
    const lesson = lessons.find(item => item.id === id)
    setScheduleError('')
    if (!live && lesson?.makeup) setCancelMakeupId(id)
    else setLessonId(id)
  }
  function startMove(id: string) {
    const lesson = lessons.find(item => item.id === id && item.status === 'Scheduled')
    if (!lesson) return
    if (live) {
      const options = changeable.find(item => item.id === id)?.options
      if (!options?.move) return
      setScheduleError('')
      setMoveId(id)
      return
    }
    if (!preview.absenceEligible(lesson.date, lesson.time)) { setApprovalRequired(true); return }
    setScheduleError(''); setMoveId(id)
  }
  function lessonCard(lesson: (typeof lessons)[number], detailed = false) {
    const options = changeable.find(item => item.id === lesson.id)?.options
    const scheduled = lesson.status === 'Scheduled'
    const label = [lesson.student.firstName, lesson.program, 'lesson', lesson.date].join(' ')
    const canMove = scheduled && (live ? options?.move : !lesson.makeup)
    const canCancel = scheduled && (!live || options?.cancel)
    const selectable = detailed && (canMove || canCancel)
    const toggle = () => setChecked(current => current.includes(lesson.id) ? current.filter(id => id !== lesson.id) : [...current, lesson.id])
    return <PortalLesson key={lesson.id} name={previewStudentName(lesson.student)} lesson={lesson} detailed={detailed} selectable={Boolean(selectable)}
      selected={checked.includes(lesson.id)} onSelect={selectable ? toggle : undefined}
      leading={selectable ? <CheckboxInput aria-label={'Include ' + label} checked={checked.includes(lesson.id)} onChange={toggle} /> : undefined}>
      {(canMove || canCancel) ? <>
        {canMove && <Button variant="secondary" size="sm" aria-label={'Reschedule ' + label} onClick={() => startMove(lesson.id)}>Reschedule lesson</Button>}
        {canCancel && <Button variant="secondary" size="sm" aria-label={'Cancel ' + label} onClick={() => openLesson(lesson.id)}>Cancel lesson</Button>}
      </> : null}
    </PortalLesson>
  }
  function renderLessons(limit?: number) {
    const rows = (limit ? lessons : listedLessons).slice(0, limit || lessonLimit)
    return rows.length ? rows.map(lesson => lessonCard(lesson, !limit)) : <NoLessons />
  }
  function openMakeups() {
    if (section === 'home') setStudentId('')
    navigate('makeups')
  }
  const makeupBlocks = <section aria-label="Makeup credits and bookings" className={styles.makeupBlocks}>
    <h2 style={{ ...typography.h2, margin: 0 }}>Makeup credits ({scopedCredits?.length ?? scopedUnused.length})</h2>
    {scopedCredits?.map(item => <MakeupCreditCard key={item.id} title={visible.students.find(student => student.id === item.studentId)?.firstName + ' · ' + item.program + ' · ' + item.duration + ' min'} status="Awaiting scheduling">
      <span className={styles.muted}>Credit from {formatScheduleDate(item.date)}</span>
      {item.expires && <span className={styles.muted}>Expires {formatScheduleDate(item.expires.slice(0, 10))}</span>}
    </MakeupCreditCard>)}
    {scopedUnused.map(item => <MakeupCreditCard key={item.id} title={visible.students.find(student => student.id === item.studentId)?.firstName + ' · ' + item.program + ' · ' + item.duration + ' min'} status="Awaiting scheduling"
      actions={<Button variant="secondary" size="sm" aria-label={`Book ${item.program} makeup ${item.date}`} onClick={() => setMakeupId(item.id)}>Schedule makeup</Button>}>
      <span className={styles.muted}>{item.service} · Credit from {formatScheduleDate(item.date)}</span>
    </MakeupCreditCard>)}
    {!(scopedCredits?.length ?? scopedUnused.length) && <p className={styles.muted}>No unused makeup credits.</p>}
    {credits.some(item => item.booking && (!studentId || item.studentId === studentId)) && <><h2 style={{ ...typography.h2, margin: 0 }}>Booked makeups</h2>{credits.map(item => item.booking && (!studentId || item.studentId === studentId) && <MakeupCreditCard key={item.id} title={visible.students.find(student => student.id === item.studentId)?.firstName + ' · ' + item.booking.program} status="Booked" actions={<Button variant="secondary" size="sm" onClick={() => setCancelMakeupId(item.id)}>Cancel makeup</Button>}><span className={styles.muted}>{formatScheduleDate(item.booking.date)} · {formatScheduleTime(item.booking.time)} · {item.booking.teacher}</span></MakeupCreditCard>)}</>}
  </section>
  const billingActions = live ? undefined : <Button variant="secondary" onClick={() => navigate('payment-methods')}>Payment methods</Button>
  const paymentModal = <Modal isOpen={Boolean(payment)} onClose={() => setPayment(null)} ariaLabel="Pay"><ModalHeader title="Pay" onClose={() => setPayment(null)} /><ModalBody>{preview && payment && <preview.PayInvoiceForm key={`${payment.kind}:${payment.invoiceId || ''}`} data={visible} account={account} intent={payment} payerOptions={payers} onApply={apply} onClose={() => setPayment(null)} onOpenBillingAccount={() => navigate('payment-methods')} />}</ModalBody></Modal>

  const studentSelector = <StudentSelector students={visible.students.map(student => ({ id: student.id, name: previewStudentName(student) }))}
    selected={studentId} onSelect={id => { setCalendarId(''); setChecked([]); setStudentId(id) }} />
  function changeWeek(next: string) {
    setCalendarId(''); setWeek(next)
    if (!live) props.onData(preview.expandPreviewCalendar(data, shiftDate(next, 6)))
  }
  function startBulk(mode: 'move' | 'cancel') {
    if (mode === 'move' ? !canBulkMove || chosenCount > 4 : !canBulkCancel) return
    if (chosenCount === 1) { const id = (live ? selectedLive : selectedBeta)[0].id; if (mode === 'move') startMove(id); else openLesson(id); setChecked([]); return }
    if (live) setBulk({ mode, items: selectedLive })
    else setBetaBulk(mode)
  }
  function finishBulk() { setChangesRevision(value => value + 1); setChecked([]); setBulk(null); setBetaBulk(null); setBulkBusy(false) }
  const bulkPanel = bulk && live?.changes && <ParentBulkLessonChanges mode={bulk.mode} items={bulk.items} lessons={live.lessons} changes={live.changes} onBack={() => setBulk(null)} onDone={finishBulk} onBusy={setBulkBusy} />
  const calendar = <WeeklySchedule records={filteredLessons} readOnly={!!live} today={live ? live.today : preview.makeupPreviewNow.slice(0, 10)} location={{ ...location, studentId }} taskLayout week={week} onWeek={changeWeek}
    onEnsure={through => { if (!live) props.onData(preview.expandPreviewCalendar(data, through)) }} onLesson={openLesson}
    onMove={startMove} onSelect={live ? setCalendarId : undefined} compact />
  return <InlineWorkspaceContext.Provider value={true}><div className={styles.portal} data-parent-portal="" style={{ fontFamily: typography.fontSans, ...(embedded ? { position: 'relative', inset: 'auto', zIndex: 'auto', minHeight: '100dvh' } : {}) }}>
    <PortalHeader>
      {live ? <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {live.askRead && <ParentAsk read={live.askRead} section={section} onOpen={target => {
          if (target.student && contentRef.current?.querySelector('[data-dependent-view="add"]')) return false
          navigate(target.section === 'account' ? 'home' : target.section)
          setAskTarget(target)
          return true
        }} />}
        {live.session}
      </div> : <Button variant="destructive" size="sm" onClick={props.onExit}><ArrowLeft size={15} aria-hidden="true" />Back to Headliner</Button>}
    </PortalHeader>
    <nav className={styles.nav} aria-label="Parent portal navigation">
      <SlidePanelTabBar style={{ padding: 0, borderBottom: 'none' }}>
        <Tabs<Section> items={[{ key: 'home', label: 'Home' }, { key: 'lessons', label: 'Lessons' }, { key: 'makeups', label: 'Makeups' }, { key: 'notes', label: 'Notes', notificationCount: unreadNotes }, { key: 'billing', label: 'Billing' }]}
          activeKey={section === 'payment-methods' ? 'billing' : section}
          onChange={navigate} scrollable style={{ flex: 1, borderBottom: 'none', alignSelf: 'stretch' }} />
      </SlidePanelTabBar>
    </nav>
    <main ref={contentRef} className={styles.content} aria-label="Parent portal">
      {confirmation}
      {bulk?.mode === 'move' ? bulkPanel : betaBulk === 'move' && preview ? <preview.FamilyReschedule items={selectedBeta} data={data} state={makeups} accountName={account.holderName} week={week} onWeek={changeWeek} onBack={() => setBetaBulk(null)}
        onConfirm={moves => { try { const next = preview.commitFamilyMoves(data, makeups, account.id, moves, preview.resolveSlots); props.onData(next.data); props.onMakeups(next.state); finishBulk(); confirm('Lesson changes saved.'); return null } catch (error) { return error instanceof Error ? error.message : 'Unable to reschedule lessons.' } }} /> : live?.changes && moveLesson?.options?.move ? <ParentMoveLesson backLabel={section === 'home' ? 'Back to home' : 'Back to lessons'} {...live.changes} lesson={moveLesson} lessons={live.lessons} onBack={() => setMoveId(null)} /> : preview && moving ? <preview.MoveLesson availableSlots={date => preview.resolveSlots({ ...data, lessons: data.lessons.filter(item => item.id !== moving.id) }, { ...makeups, items: makeups.items.filter(item => item.id !== moving.id) }, { id: moving.id, lessonId: moving.id, studentId: moving.student.id, enrollmentId: moving.enrollmentId, date: moving.date, program: moving.program, duration: moving.duration, teacher: moving.teacher, service: moving.enrollment.service }, date, moving.program, false)} key={moving.id} item={moving} data={visible} state={makeups} initialDate={moving.date} accountName={previewStudentName(moving.student)} onBack={() => setMoveId(null)} onMove={booking => {
        try { const next = preview.applyParentScheduleAction(data, makeups, account.id, { kind: 'move', id: moving.id, booking }, preview.resolveSlots); props.onData(next.data); props.onMakeups(next.state); setMoveId(null); confirm('I’ve rescheduled the lesson.'); return null } catch (error) { return error instanceof Error ? error.message : 'Unable to reschedule lesson.' }
      }} /> : preview && selectedMakeup ? <preview.MakeupWorkspace sidebar={makeupBlocks} availableSlots={date => preview.resolveSlots(data, makeups, selectedMakeup, date, selectedMakeup.program, false)} key={selectedMakeup.id} data={visible} state={makeups} makeup={selectedMakeup} accountName={selectedChild ? previewStudentName(selectedChild) : account.holderName} onBack={() => setMakeupId(null)} onBook={booking => {
        try { props.onMakeups(preview.applyParentScheduleAction(data, makeups, account.id, { kind: 'book', id: selectedMakeup.id, booking }, preview.resolveSlots).state); setMakeupId(null); confirm('I’ve booked the makeup lesson.'); return null } catch (error) { return error instanceof Error ? error.message : 'Unable to book makeup.' }
      }} /> : section === 'makeups' && !selectedLesson ? <><PortalHeading title="Makeups">{studentSelector}</PortalHeading>{live?.booking?.(studentId) || makeupBlocks}</> : selectedLesson ? <LessonPreview policy={!!live} eligible={cancelling?.options?.credit ?? preview?.absenceEligible(selectedLesson.date, selectedLesson.time) ?? false} readOnly={!!live && !cancelling} key={selectedLesson.id} lesson={selectedLesson} parent absence={makeups.absences.find(item => item.lessonId === selectedLesson.id)} backLabel={section === 'home' ? 'Back to home' : 'Back to lessons'} onBack={() => setLessonId(null)} onSchedule={id => { setLessonId(null); setMakeupId(id) }} onCancel={() => {
        if (live?.changes && cancelling) return changeLesson({ ...live.changes, refresh: () => { setLessonId(null); live.changes?.refresh() } }, cancelling, 'cancel')
        if (!preview) return null
        try { const next = preview.recordPreviewAbsence(data, makeups, account.id, selectedLesson.id, false, true); props.onData(next.data); props.onMakeups(next.state); confirm('I’ve cancelled the lesson.'); return null } catch (error) { return error instanceof Error ? error.message : 'Unable to cancel lesson.' }
      }} /> : selectedInvoice ? <InvoicePreview invoice={selectedInvoice} onBack={() => setInvoiceId(null)} onPay={!live && selectedInvoice.status === 'Open' ? () => setPayment({ kind: 'pay', invoiceId: selectedInvoice.id }) : undefined} /> : section === 'home' ? null : section === 'notes' ? <ParentNotes selected={studentId} onSelect={setStudentId} readOnly={!!live && !live.canWriteNotes} operational={!!live} drafts={noteDrafts} onDraft={(id, text) => setNoteDrafts(current => ({ ...current, [id]: text }))} data={visible} account={account} notes={notes} onSave={onSaveNote} onRead={live?.markNoteRead} /> : section === 'lessons' ? <>
        <PortalHeading title="Lessons">
          <div className={styles.lessonToolbar}>{studentSelector}
            {lessonPeriod === 'upcoming' && <div role="group" aria-label="Lesson view">{(['list', 'calendar'] as const).map(value => <ControlButton key={value} kind="toggle" aria-pressed={view === value} selected={view === value} onClick={() => { setView(value); setChecked([]) }}>{value === 'list' ? <List size={16} aria-hidden="true" /> : <Grid2X2 size={16} aria-hidden="true" />}{value === 'list' ? 'List' : 'Calendar'}</ControlButton>)}</div>}
          </div>
        </PortalHeading>
        <Tabs<'upcoming' | 'past'> items={[{ key: 'upcoming', label: 'Upcoming' }, { key: 'past', label: 'Past lessons' }]} activeKey={lessonPeriod} ariaLabel="Lesson period" onChange={period => { setLessonPeriod(period); setChecked([]); setCalendarId('') }} />
        {lessonPeriod === 'past' ? <ParentAttendance records={pastLessons} students={visible.students.map(student => ({ id: student.id, name: previewStudentName(student) }))} studentId={studentId} /> : <>
        <LessonSelectionToolbar mode={dateView} calendar={view === 'calendar'} onMode={mode => { setDateView(mode); setChecked([]); if (!live && mode === 'range') props.onData(preview.expandPreviewCalendar(data, rangeEnd)) }}
          week={week} lastDate={shiftDate(week, 6)} onWeek={changeWeek} previousDisabled={!!live && week <= weekStart(today)} nextDisabled={!!live && shiftDate(week, 6) >= horizon}
          horizon={horizon} from={rangeStart} through={live && rangeEnd > horizon ? horizon : rangeEnd} onFrom={date => { setRangeStart(date); setChecked([]) }} onThrough={date => { setRangeEnd(date); setChecked([]); if (!live) props.onData(preview.expandPreviewCalendar(data, date)) }}
          count={chosenCount} resultCount={listedLessons.length} onClear={() => setChecked([])}
          onReschedule={() => startBulk('move')} onCancel={() => startBulk('cancel')}
          rescheduleDisabledReason={!canBulkMove ? 'Select lessons eligible for rescheduling.' : undefined} cancelDisabledReason={!canBulkCancel ? 'Select lessons eligible for cancellation.' : undefined} />
        {scheduleError && <p role="alert">{scheduleError}</p>}
        {live?.changes && <ParentLessonChangeRequests key={changesRevision} tenant={live.changes.tenant} transport={live.changes.transport} studentId={studentId} onChanged={live.changes.refresh} />}
        {view === 'calendar' ? <>{calendarLesson && lessonCard(calendarLesson, true)}{calendar}</> : <>
          {renderLessons()}
          {listedLessons.length > lessonLimit && <Button variant="secondary" size="sm" onClick={() => setLessonLimit(value => value + 16)}>Show more lessons</Button>}
        </>}
        </>}
      </> : live ? <ParentBilling askTarget={askTarget} family={live} tenant={live.billingTenant} review={live.reviewBilling} /> : section === 'billing' ? <>
        <PortalHeading title="Billing" subtitle={`Invoices billed to ${account.holderName}.`} right={billingActions} />
        <DenseSectionPanel title={totalKnown ? `${previewMoney(balance, 'USD')} due` : 'Balance unavailable'} headingLevel="h2" actions={!live && open.length > 1 ? <Button variant="secondary" onClick={() => setPayment({ kind: 'pay-all', invoiceIds: open.map(invoice => invoice.id) })}>Pay total</Button> : undefined}>{!live && <span className={styles.muted}>Payments use the saved payment method you choose. You’ll review before confirming.</span>}</DenseSectionPanel>
        <section aria-label="Your invoices" className={styles.stack}><InvoiceHistoryFilter value={invoiceView} onChange={setInvoiceView} />{filterInvoiceHistory(visible.invoices, invoiceView).map(invoice => <InvoiceCard key={invoice.id} invoice={invoice} onView={() => setInvoiceId(invoice.id)} onPay={live ? undefined : () => setPayment({ kind: 'pay', invoiceId: invoice.id })} />)}{!filterInvoiceHistory(visible.invoices, invoiceView).length && <EmptyState icon={<Receipt />} title={invoiceView === 'past' ? 'No past invoices' : invoiceView === 'unpaid' ? 'No unpaid invoices' : 'No invoices'} />}</section>
      </> : <>
        <BackControl label="Back to billing" showLabel onClick={() => navigate('billing')} /><PortalHeading title="Payment methods" subtitle={`Saved for ${account.holderName}. A different name on a card does not change your account.`} />
        <DenseSectionPanel title="Your saved cards" headingLevel="h2"><preview.Cards data={visible} account={account} intent={{ kind: 'cards' }} payerOptions={payers} onApply={apply} onClose={() => navigate('billing')} /></DenseSectionPanel>
      </>}
      {(openedHome || section === 'home') && <div hidden={!homeVisible} className={styles.homeFamily}>
        <PortalHome profile={holderContact && <ContactEditor title="Account holder" hideName list editLabel="Edit profile" panelEdit panelOpen={homeVisible}
          identity={<div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}><Avatar firstName={holderContact.firstName} lastName={holderContact.lastName} size={40} /><FieldValue style={{ fontWeight: typography.weightSemibold }}>{account.holderName}</FieldValue></div>} readOnly={!!live && !live.saveContact} lockEmail={!!live} contact={holderContact} accountId={account.id} onApply={live?.saveContact ?? apply}
          actions={holderStudent && <Button variant="secondary" size="sm" onClick={() => { navigate('lessons'); setStudentId(holderStudent.id) }}>View lessons</Button>}>
          {holderStudent && <PortalStudentPrograms student={holderStudent} />}
        </ContactEditor>} upcoming={renderLessons(4)}
          onLessons={() => { setStudentId(''); setLessonPeriod('upcoming'); navigate('lessons') }}>
          <DenseSectionPanel title="Your balance" headingLevel="h2" actions={<Button variant={hasOverdueInvoices ? 'destructive' : 'secondary'} size="sm" onClick={() => navigate('billing')}>View billing</Button>}><p className={styles.amount}>{totalKnown ? previewMoney(balance, 'USD') : '—'}</p>{nextPayment && <p className={styles.muted}>Next payment · {formatScheduleDate(nextPayment)}</p>}<span className={styles.muted}>{!totalKnown ? 'Balance unavailable' : open.length ? `${open.length} unpaid invoice${open.length === 1 ? '' : 's'} billed to you` : 'You’re all paid up.'}</span></DenseSectionPanel>
          <DenseSectionPanel title="Makeup credits" headingLevel="h2" actions={<Button variant="secondary" size="sm" onClick={openMakeups}>View credits</Button>}><strong>{available} available</strong><p className={styles.muted}>Choose a time that works for you. Credits stay with the student they were issued to.</p></DenseSectionPanel>
        </PortalHome>
        {preview && <preview.ParentEnrollmentQueue accountId={account.id} />}
        <ParentFamilyGroup dependentsTitle="Your children" editableChildren={live?.editableChildren} readOnly={!!live && !live.saveDependent} account={account} students={live?.dependents ?? visible.students.filter(student => student.id !== account.holderId)} onApply={live?.saveDependent ?? apply}
          renderDependent={(student, locked) => {
            const overview = homeStudents.find(item => item.id === student.id)
            return <ContactEditor title={previewStudentName(student)} hideName list birthdayFirst editBelow readOnly={locked} contact={student} accountId={account.id} onApply={live?.saveDependent ?? apply}
              actions={<Button variant="secondary" size="sm" onClick={() => { navigate('lessons'); setStudentId(student.id) }}>View {student.firstName}’s lessons</Button>}>
              {overview && <PortalStudentPrograms student={overview} />}
            </ContactEditor>
          }} />
      </div>}

    </main>{paymentModal}
    {bulk?.mode === 'cancel' && bulkPanel}
    {betaBulk === 'cancel' && preview && <LessonCancellationDialog items={selectedBeta} count={chosenCount} onClose={() => setBetaBulk(null)} policy={item => preview.absenceEligible(item.date, item.time) ? selectedBeta.find(row => row.id === item.id)?.makeup ? 'Makeup credit returns to the makeup bin.' : 'A makeup credit will be added.' : 'Less than 24 hours away: no makeup credit will be added or returned.'} onConfirm={() => { try { const next = preview.cancelFamilyLessons(data, makeups, account.id, selectedBeta.map(item => item.id), true); props.onData(next.data); props.onMakeups(next.state); finishBulk(); confirm('Lessons cancelled.'); return null } catch (error) { return error instanceof Error ? error.message : 'Unable to cancel lessons.' } }} />}
    <Modal isOpen={approvalRequired} onClose={() => setApprovalRequired(false)} ariaLabel="Staff approval required"><ModalHeader title="Staff approval required" onClose={() => setApprovalRequired(false)} /><ModalBody><p>Rescheduling less than {moveLesson?.options?.notice ?? 24} hours before a lesson requires staff approval. Contact the academy.</p><Button onClick={() => setApprovalRequired(false)}>Got it</Button></ModalBody></Modal>
    <Modal isOpen={Boolean(preview && cancellingMakeup)} onClose={() => setCancelMakeupId(null)} ariaLabel="Cancel makeup lesson"><ModalHeader title="Cancel makeup lesson" onClose={() => setCancelMakeupId(null)} /><ModalBody><p>{cancellingMakeup && `${previewStudentName(cancellingMakeup.student)} · ${cancellingMakeup.program} · ${formatScheduleDate(cancellingMakeup.date)} · ${formatScheduleTime(cancellingMakeup.time)}`}</p><p>{preview && cancellingMakeup && preview.absenceEligible(cancellingMakeup.date, cancellingMakeup.time) ? 'Cancelling returns this makeup credit so you can book another time.' : 'Less than 24 hours remain. Cancelling will forfeit this makeup credit.'}</p><Button variant="secondary" onClick={() => setCancelMakeupId(null)}>Keep lesson</Button><ConfirmActionButton variant="destructive" onClick={() => { if (!preview || !cancellingMakeup) return; try { const next = preview.applyParentScheduleAction(data, makeups, account.id, { kind: 'cancel-makeup', id: cancellingMakeup.id }); props.onMakeups(next.state); setCancelMakeupId(null); confirm('I’ve cancelled the makeup lesson.'); setScheduleError('') } catch (error) { setScheduleError(error instanceof Error ? error.message : 'Unable to cancel makeup.') } }}>Cancel makeup lesson</ConfirmActionButton>{scheduleError && <p role="alert">{scheduleError}</p>}</ModalBody></Modal>
  </div></InlineWorkspaceContext.Provider>
}

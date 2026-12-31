'use client'

import { ContactProfileLink } from '@/components/ui/ContactProfileLink'
import { bookingReviewLabel, readBookingReview, type BookingReview } from '@/lib/academy/booking-review'
import { calendarRefusal } from '@/lib/calendar-refusals'

import { PageHeader } from '@/components/ui/PageHeader'
import { PageContainer } from '@/components/ui/PageContainer'

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { FamilyPreviewData } from '@/lib/academy/academy-family-preview'
import type { AcademyGroup } from '@/lib/academy/academy-explorer'
import type { ExplorerEvent } from '@/lib/academy/event-explorer'
import type { SetupRecord } from '@/components/academy/content-studio-prototype/school-setup/setup-content'
import { betaCalendarOccurrences, betaShiftDate, betaWeekDates, betaWeekdayName, betaWeekStart, currentMoveSource, type CalendarOccurrence } from '@/lib/academy/beta-academy-calendar'
import { betaAcademyTeachers, betaAvailableTeachers, type BetaAcademyTeacher, type BetaTeachingLoad } from '@/lib/academy/beta-academy-schedule'
import { expandPreviewCalendar } from '@/lib/academy/academy-makeup-preview'
import ContactBulkComposer from '@/components/inbox/ContactBulkComposer'
import StudentWorkspaceV3 from '../content-studio-prototype/students/StudentWorkspaceV3'
import { academyRescheduleAvailability } from '@/lib/academy/academy-reschedule-availability'
import { commitFamilyMovesWithRooms, familyLessonSlots, type FamilyMoves } from '@/lib/academy/family-reschedule'
import { ConfirmActionButton } from '../content-studio-prototype/students/ConfirmActionButton'
import { formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import { FamilyRescheduleCards } from '../content-studio-prototype/students/FamilyReschedule'
import { CalendarFilter } from './CalendarFilters'
import CalendarBookingModal, { type BookingPrefill } from './CalendarBookingModal'
import { useCalendarEnrollment } from './CalendarEnrollmentContext'
import { BookableSlot } from './BookableSlot'
import { bookingReason, saveCalendarBooking, roomRecords, configuredBlocks, isStaffDuty, teacherHours, type CalendarBooking } from '@/lib/academy/academy-calendar-booking'
import { Checkbox } from '@/components/ui/Checkbox'
import { Input } from '@/components/ui/Input'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Avatar } from '@/components/ui/Avatar'
import { ChevronLeft, ChevronRight, X, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { ControlButton } from '@/components/ui/ControlButton'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { CalendarTimeGrid } from '../content-studio-prototype/enrollment/CalendarTimeGrid'
import { CalendarBookingBlock } from '../content-studio-prototype/enrollment/CalendarBookingBlock'
import { previewCalendarLessons, type PreviewMakeup, type MakeupPreviewState } from '@/lib/academy/academy-makeup-preview'
import { calendarResources, calendarResourceIds, calendarServiceName, type CalendarPerspective } from '@/lib/academy/academy-calendar-resources'
import { placeCalendarBlocks } from '@/lib/academy/academy-calendar-layout'
import { calendarServiceStyle, calendarStudentStyle } from '@/lib/calendar-appearance'
import calendarStyles from '../content-studio-prototype/enrollment/enrollment.module.css'
import { Select } from '@/components/ui/Select'
import { Tabs } from '@/components/ui/Tabs'
import { workspaceInitial } from '@/lib/academy/academy-student-preview'
import { Notice } from '@/components/ui/Notice'
import { SlidePanel } from '@/components/ui/SlidePanel'
import { SlidePanelHeader } from '@/components/ui/SlidePanelHeader'
import { useIsMobile } from '@/lib/useMediaQuery'
import { attendanceOutcomes, changeSessionOccurrence, markParticipantAttendance } from '@/lib/academy/academy-session'
import { colors, radius, spacing, typography } from '@/lib/tokens'

type Filters = { staff: string[]; room: string[]; service: string[] }

const blankFilters: Filters = { staff: [], room: [], service: [] }
const startMinutes = 9 * 60
const endMinutes = 21 * 60
const rows = Math.round((endMinutes - startMinutes) / 15)
const inspectorWidth = 440
const inspectorLabel = { display: 'block', color: colors.textSecondary, fontSize: typography.sizeSm, marginBottom: spacing.xs }
const inspectorValue = { margin: 0, fontWeight: typography.weightSemibold, overflowWrap: 'anywhere' as const }
/** A quiet label for what kind of booking this is; it must never shout over the lesson name. */
const inspectorChip: CSSProperties = { padding: '1px 7px', borderRadius: radius.sm, border: `1px solid ${colors.border}`, background: colors.surfaceMuted, color: colors.textSecondary, fontSize: typography.sizeXs, lineHeight: '16px' }
function inspectorTimeRange(start: string, end: string) {
  const from = formatScheduleTime(start).toUpperCase()
  const to = formatScheduleTime(end).toUpperCase()
  return `${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from}–${to}`
}
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
const dayName = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

export default function AcademyCalendar({ onCancelBooking, onInvoiceBooking, data, groups, events, setup, today, onApply, makeups, onDemoChange, onSetup, onEnroll, initialReschedule, siblingRequest, rescheduleAccount, initialScope, canCreateBookings = true, canCreateLessons = true, onStartLesson, onChooseEvent, onOpenEvent, onPrivateMakeups, initialBooking, onBookingClose, externalOccurrences, financialReview = false, onLessonCorrection, onExit }: {
  onEnroll: (booking: CalendarBooking, action: 'staff' | 'send') => void
  /** Off until enrolment can create real lessons; the week stays readable meanwhile. */
  onCancelBooking?: (bookingId: string) => Promise<boolean>
  onInvoiceBooking?: (data: FamilyPreviewData, invoice: import('@/lib/academy/booking-invoice').BookingInvoice) => Promise<boolean>
  canCreateBookings?: boolean
  /** Lessons are created through enrolment; the card chooser opens that form. */
  canCreateLessons?: boolean
  /** Start the native enrollment form from a lesson card. */
  onStartLesson?: (single: boolean) => void
  onChooseEvent?: (instructor?: string) => void
  onPrivateMakeups?: (enrollment: string, showBooking: (date: string, id: string) => void) => void
  onOpenEvent?: (id: string) => void
  initialBooking?: BookingPrefill
  onBookingClose?: () => void
  /** Lesson to open for rescheduling on arrival, so other surfaces can deep-link here. */
  initialReschedule?: string
  siblingRequest?: string
  rescheduleAccount?: string
  initialScope?: { kind: 'student' | 'family'; id: string }
  onSetup: (setup: Record<string, SetupRecord[]>) => void
  makeups?: MakeupPreviewState
  onDemoChange?: (data: FamilyPreviewData, makeups: MakeupPreviewState) => void
  data: FamilyPreviewData
  groups: readonly AcademyGroup[]
  events: readonly ExplorerEvent[]
  load: readonly BetaTeachingLoad[]
  setup: Record<string, SetupRecord[]>
  /** Lessons from the school's operational calendar, already shaped for the grid. */
  externalOccurrences?: CalendarOccurrence[]
  financialReview?: boolean
  /** Correct a lesson that lives in the database. Absent in the preview, which has its own data. */
  onLessonCorrection?: (input: {
    occurrenceId: string
    status: 'confirmed' | 'cancelled'
    date?: string
    time?: string
    teacher?: string
    initiator?: 'family' | 'teacher' | 'school'
    reason?: string
    credit?: boolean
    charge?: boolean
  }) => Promise<string | null | undefined>
  today: string
  onExit: () => void
  onApply: (change: (current: FamilyPreviewData) => FamilyPreviewData) => void
}) {
  const sharedBooking = useCalendarEnrollment()
  const mobile = useIsMobile()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [week, setWeek] = useState(() => betaWeekStart(today))
  const [dayMode, setDayMode] = useState(true)
  const [perspective, setPerspective] = useState<CalendarPerspective>('teacher')
  const [anchor, setAnchor] = useState({ top: 100, left: 100 })
  const inspectorRef = useRef<HTMLDivElement>(null)
  const blockRef = useRef<HTMLElement | null>(null)
  const returnScroll = useRef({ x: 0, y: 0 })
  const [focusDate, setFocusDate] = useState(today)
  const scheduleRef = useRef<HTMLDivElement>(null)
  const [bookedMakeup, setBookedMakeup] = useState('')
  useEffect(() => {
    if (!bookedMakeup) return
    const grid = scheduleRef.current?.querySelector<HTMLElement>('[data-calendar-grid]')
    const block = grid?.querySelector<HTMLElement>(`[data-booking-id="${CSS.escape(bookedMakeup)}"]`)
    if (!grid || !block) return
    // A week can be wider than the screen. Leave the sticky time axis clear.
    const axis = grid.firstElementChild?.firstElementChild
    const bounds = grid.getBoundingClientRect()
    const lesson = block.getBoundingClientRect()
    const left = bounds.left + (axis?.getBoundingClientRect().width ?? 0) + grid.clientLeft
    const top = bounds.top + (axis?.firstElementChild?.getBoundingClientRect().height ?? 0)
    if (lesson.top < Math.max(0, top) || lesson.bottom > Math.min(innerHeight, bounds.bottom)) {
      block.scrollIntoView({ block: 'center', inline: 'nearest' })
    }
    if (lesson.left < left || lesson.right > bounds.right) {
      grid.scrollLeft += block.getBoundingClientRect().left - left
    }
  }, [bookedMakeup])
  const [filters, setFilters] = useState<Filters>(blankFilters)
  const [selected, setSelected] = useState<CalendarOccurrence | null>(null)
  const [booking, setBooking] = useState<BookingPrefill | null>(initialBooking ?? null)
  const [showUnavailable, setShowUnavailable] = useState(true)
  // Columns, not slots: a teacher who works no hours in the visible range has nothing to show.
  const [hideUnavailableColumns, setHideUnavailableColumns] = useState(false)
  const drawing = useRef<{ date: string; time: string; resource: string; column: string } | null>(null)
  const [drawEnd, setDrawEnd] = useState<string | null>(null)
  useEffect(() => {
    const clear = () => { drawing.current = null; setDrawEnd(null) }
    window.addEventListener('pointerup', clear)
    window.addEventListener('pointercancel', clear)
    return () => { window.removeEventListener('pointerup', clear); window.removeEventListener('pointercancel', clear) }
  }, [])
  const [message, setMessage] = useState<{ contactId: string; channel: 'sms' | 'email' } | null>(null)
  const [studentPanel, setStudentPanel] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [reschedule, setReschedule] = useState<CalendarOccurrence | null>(null)
  // Occurrences that came from the database are corrected there, not in the preview document.
  const externalIds = useMemo(() => new Set((externalOccurrences || []).map(item => item.id)), [externalOccurrences])
  // The reschedule is the calendar in a mode: candidate cells on the same grid, not another grid.
  const [scope, setScope] = useState<{ kind: 'student' | 'family'; id: string } | null>(initialScope || null)
  const [pick, setPick] = useState<{ date: string; time: string; teacher: string; program: string } | null>(null)
  const [moves, setMoves] = useState<FamilyMoves>({})
  const [focusedLesson, setFocusedLesson] = useState('')
  const [familyError, setFamilyError] = useState('')
  const [familyStaff, setFamilyStaff] = useState<Record<string, string>>({})
  const familyPlanning = Boolean(siblingRequest)
  const rescheduling = Boolean(reschedule || familyPlanning)
  const draftCount = Object.keys(moves).length
  const familyLessons = useMemo(() => {
    if (!initialReschedule || !siblingRequest || !rescheduleAccount) return []
    const ids = [initialReschedule, ...siblingRequest.split(',')]
    if (ids.length > 4 || new Set(ids).size !== ids.length) return []
    const account = data.accounts.find(item => item.id === rescheduleAccount)
    const through = ids.map(id => id.match(/:calendar:(\d{4}-\d{2}-\d{2})$/)?.[1]).filter((date): date is string => Boolean(date) && Number.isFinite(Date.parse(date!))).sort().at(-1)
    const snapshot = through ? expandPreviewCalendar(data, through) : data
    const items = previewCalendarLessons(snapshot, makeups?.items || [], workspaceInitial)
    const selected = ids.map(id => items.find(item => item.id === id && item.status === 'Scheduled' && account?.studentIds.includes(item.student.id)))
    return selected.every(item => item !== undefined) ? selected : []
  }, [data, makeups, initialReschedule, siblingRequest, rescheduleAccount])
  const familyFocus = familyLessons.find(item => item.id === focusedLesson) || familyLessons[0]
  const rescheduleConsumed = useRef(false)
  // Where the reschedule was opened from, read after mount so the header does not diverge on hydration.
  const [backLabel, setBackLabel] = useState('Calendar')
  const [done, setDone] = useState<{ title: string; when: string; teacher: string; room?: string }[] | null>(null)
  // A reschedule is two round trips (review, then apply); without this the hold-to-confirm
  // button is the only sign of life and the screen looks frozen.
  const [working, setWorking] = useState('')
  useEffect(() => { if (new URLSearchParams(window.location.search).get('backTo') === 'record') setBackLabel('Family') }, [])
  // A cancellation records why it happened, because billing, make-ups and the family
  // message all follow from that answer, not from the status string alone.
  const [cancelTarget, setCancelTarget] = useState<CalendarOccurrence | null>(null)
  const [requestedBy, setRequestedBy] = useState<'' | 'family' | 'teacher' | 'school'>('')
  const [cancelReason, setCancelReason] = useState('Family cancelled')
  const [cancelCredit, setCancelCredit] = useState(true)
  const [cancelCharge, setCancelCharge] = useState(false)

  const dates = useMemo(() => (dayMode && !rescheduling ? [focusDate] : betaWeekDates(week)), [dayMode, focusDate, week, rescheduling])
  // The same recurring expansion the family portal sees, so both agree.
  const expanded = useMemo(() => expandPreviewCalendar(data, dates[dates.length - 1]), [data, dates])
  const occurrences = useMemo(() => [
    ...betaCalendarOccurrences({ ...expanded, calendarBookings: [...(expanded.calendarBookings || []), ...configuredBlocks(setup)] }, groups, events, dates).map(item => {
      const booking = [...(expanded.calendarBookings || []), ...configuredBlocks(setup)].find(booking => booking.id === item.bookingId)
      return booking ? { ...item, room: roomRecords(setup).find(room => room.id === booking.roomId)?.name || '', teacherName: setup.teachers.find(teacher => teacher.id === booking.teacherId)?.values.name || '' } : item
    }),
    ...(externalOccurrences || []),
  ], [expanded, groups, events, dates, setup, externalOccurrences])
  // The scope is the difference between the whole school and one family's week.
  const scopeSummary = useMemo(() => {
    if (!scope) return null
    if (scope.kind === 'student') {
      const student = data.students.find(item => item.id === scope.id)
      if (!student) return null
      return { name: `${student.firstName} ${student.lastName}`.trim(), lessons: student.enrollments.map(item => item.program).filter(Boolean), teachers: Array.from(new Set(student.enrollments.map(item => item.teacher).filter(Boolean))) }
    }
    const account = data.accounts.find(item => item.id === scope.id)
    if (!account) return null
    const students = data.students.filter(item => account.studentIds.includes(item.id))
    return { name: account.holderName, lessons: Array.from(new Set(students.flatMap(item => item.enrollments.map(enrollment => enrollment.program)).filter(Boolean))), teachers: Array.from(new Set(students.flatMap(item => item.enrollments.map(enrollment => enrollment.teacher)).filter(Boolean))) }
  }, [scope, data])
  const scopeStudents = useMemo(() => {
    if (!scope) return null
    if (scope.kind === 'student') return new Set([scope.id])
    const account = data.accounts.find(item => item.id === scope.id)
    return new Set(account ? account.studentIds : [])
  }, [scope, data])
  const visible = useMemo(() => occurrences.filter(item => (showUnavailable || item.kind !== 'block') &&
    (!filters.staff.length || calendarResourceIds(item, 'teacher', setup).some(id => filters.staff.includes(id))) &&
    (!filters.room.length || filters.room.includes(item.room || 'Unassigned')) &&
    (!filters.service.length || filters.service.includes(calendarServiceName(item, setup)))), [occurrences, filters, setup, showUnavailable])
  const academyTeachers = useMemo(() => betaAcademyTeachers(setup), [setup])
  // Most lessons here start in the afternoon, so a morning of empty rows is scrolling for nothing.
  // Open at noon when the day's first lesson is at least two and a half hours in, otherwise just
  // above that first lesson - a Saturday with 9am classes still starts at the top.
  const initialScroll = useMemo(() => {
    const inRange = visible.filter(item => dates.includes(item.date) && item.kind !== 'block')
    if (!inRange.length) return undefined
    const first = Math.min(...inRange.map(item => minutesOf(item.start)))
    return first - startMinutes >= 150 ? '12:00' : clock(Math.max(startMinutes, first - 30))
  }, [visible, dates])
  // An imported lesson is taught by its own instructor, and those people are often not on the
  // School Setup staff list. Offering only configured staff meant a move either had no valid
  // teacher or reassigned the lesson to someone who teaches nothing on this calendar.
  const operationalTeachers = useMemo(() => {
    const seen = new Map<string, { name: string; programs: Set<string>; serviceIds: Set<string>; days: Set<number>; from: number; to: number }>()
    for (const item of externalOccurrences || []) {
      if (!item.teacherId || item.kind === 'block') continue
      const entry = seen.get(item.teacherId) || { name: '', programs: new Set<string>(), serviceIds: new Set<string>(), days: new Set<number>(), from: endMinutes, to: startMinutes }
      entry.name = entry.name || item.teacherName || ''
      if (item.title) entry.programs.add(item.title)
      if (item.serviceId) entry.serviceIds.add(item.serviceId)
      entry.days.add(new Date(`${item.date}T12:00:00Z`).getUTCDay())
      entry.from = Math.min(entry.from, minutesOf(item.start))
      entry.to = Math.max(entry.to, minutesOf(item.end))
      seen.set(item.teacherId, entry)
    }
    return [...seen.entries()].map(([id, entry]) => {
      const days = [...entry.days].sort()
      const from = entry.from < entry.to ? entry.from : startMinutes
      const to = entry.from < entry.to ? entry.to : endMinutes
      const teacher: BetaAcademyTeacher = {
        id, name: entry.name, values: {}, location: '', instruments: [...entry.programs],
        blocks: days.map(day => ({ day, from, to })),
      }
      const record = {
        id,
        values: {
          name: entry.name,
          // School Setup counts Monday as 0; the grid's own fallback blocks use the JS day.
          availability: JSON.stringify(days.map((day, index) => ({ id: `operational-${index}`, day: (day + 6) % 7, from, to }))),
          assignments: JSON.stringify([...entry.serviceIds].map(serviceId => ({ serviceId }))),
        },
      } as unknown as SetupRecord
      return { teacher, record }
    })
  }, [externalOccurrences])
  const teachingPool = useMemo(() => [...academyTeachers, ...operationalTeachers.map(item => item.teacher)], [academyTeachers, operationalTeachers])
  // A lesson that lives in the operational calendar can only be given to someone who teaches
  // there: a configured staff member with no calendar presence cannot be resolved by the write.
  const reschedulePool = useMemo(() => {
    if (!reschedule || !externalIds.has(reschedule.id)) return teachingPool
    const known = new Set(operationalTeachers.map(item => item.teacher.id))
    return teachingPool.filter(teacher => known.has(teacher.id) || (externalOccurrences || []).some(item => item.teacherName === teacher.name))
  }, [reschedule, externalIds, teachingPool, operationalTeachers, externalOccurrences])
  // The validator reads hours and assignments from setup records, so the same instructors
  // are described there too; otherwise a teacher the grid offers is "not in the academy".
  const validationSetup = useMemo(() => ({ ...setup, teachers: [...(setup.teachers || []), ...operationalTeachers.map(item => item.record)] }), [setup, operationalTeachers])

  const resources = useMemo(() => calendarResources(perspective, setup, occurrences), [perspective, setup, occurrences])
  // Which resources have any opening at all in the visible range. A column with nothing to show
  // is noise - Saturdays with half the staff, Sundays with one teacher - so it can be hidden.
  // Never let the filter empty the grid: a guess about availability must not hide the calendar.
  const openResources = useMemo(() => {
    const hasHours = (id: string) => dates.some(date => teacherHours(setup, id, date).length > 0)
    const teachers = setup.teachers || []
    if (perspective === 'teacher') return new Set(teachers.filter(record => hasHours(record.id)).map(record => record.id))
    if (perspective === 'room') return new Set(roomRecords(setup).filter(room => Number(room.capacity) > 0).map(room => room.id))
    return new Set((setup.services || []).filter(service => teachers.some(record => String(record.values.assignments || '').includes(service.id) && hasHours(record.id))).map(service => service.id))
  }, [dates, setup, perspective])
  const columnResources = useMemo(() => {
    if (!hideUnavailableColumns || rescheduling) return resources
    const kept = resources.filter(resource => openResources.has(resource.id))
    return kept.length ? kept : resources
  }, [hideUnavailableColumns, rescheduling, resources, openResources])
  const columnFilterLabel = perspective === 'teacher' ? 'Show only staff with availability' : perspective === 'room' ? 'Show only rooms with availability' : 'Show only services with availability'
  // Being able to tell at a glance whether the view is on today is what the date row is for.
  const onToday = dayMode && !rescheduling ? focusDate === today : week === betaWeekStart(today)
  const filterCount = filters.staff.length + filters.room.length + filters.service.length + Number(!showUnavailable) + Number(hideUnavailableColumns)
  const allWeek = !dayMode
  const columns = dayMode
    ? columnResources.map(resource => ({ id: resource.id, date: focusDate, resource }))
    : dates.map(date => ({ id: date, date, resource: { id: '', name: 'All' } }))
  const times = Array.from({ length: rows }, (_, index) => clock(startMinutes + index * 15))
  const taskItem = reschedule ? previewCalendarLessons(expanded, [], workspaceInitial).find(item => item.id === (reschedule.participantLessonIds?.[0] || reschedule.id)) : undefined
  // A lesson from the database has no entry in the preview document, so rescheduling it
  // must plan from its own details rather than from a lookup that cannot succeed.
  const rescheduleTarget = useMemo(() => {
    if (taskItem) return { duration: taskItem.duration, program: taskItem.program, studentId: taskItem.student.id }
    if (!reschedule) return null
    return {
      duration: minutesOf(reschedule.end) - minutesOf(reschedule.start),
      program: reschedule.program || reschedule.title,
      studentId: reschedule.studentIds[0] || '',
    }
  }, [taskItem, reschedule])
  // A database lesson has no workspace task, so the grid's cards are built from the lesson
  // itself. Without this the slot count was right while the board drew nothing at all.
  const databaseFocus = useMemo(() => (taskItem || !reschedule || !rescheduleTarget ? undefined : {
    id: reschedule.id,
    duration: rescheduleTarget.duration,
    program: rescheduleTarget.program,
    teacher: reschedule.teacherName,
    service: rescheduleTarget.program,
    student: {
      id: rescheduleTarget.studentId,
      firstName: (reschedule.studentNames[0] || '').split(' ')[0] || '',
      lastName: (reschedule.studentNames[0] || '').split(' ').slice(1).join(' '),
      enrollments: [],
    },
    enrollment: { service: rescheduleTarget.program },
  } as unknown as NonNullable<typeof taskItem>), [taskItem, reschedule, rescheduleTarget])
  // The lesson being moved, whether it comes from the workspace document or the database.
  const rescheduleLesson = taskItem || databaseFocus
  const familyStudentIds = familyLessons.map(item => item.student.id)
  const familyColor = (item: NonNullable<typeof familyFocus>) => calendarStudentStyle(item.student.id, familyStudentIds)
  const singleColor = taskItem ? calendarServiceStyle({ kind: 'lesson', serviceType: taskItem.enrollment.service, program: taskItem.program }) : {}
  // While rescheduling the columns are days, not resources: the slot is the decision, and the
  // teacher follows from it, so a cell can never mean two different teachers at once.
  // Candidate times per visible day: computed once so every cell answers from one set, and so
  // the cells and the confirm button cannot disagree about what is available.
  // Rescheduling is a week of days: the decision is "which day and time", and the teacher
  // comes from whoever is free there.
  const rescheduleDates = useMemo(() => betaWeekDates(week).slice(0, 6), [week])
  const gridColumns = rescheduling ? rescheduleDates.map(date => ({ id: date, date, resource: { id: '', name: '' } })) : columns
  // Dotted candidate blocks, one per open time, naming who could teach it.
  const candidateBlocks = useMemo(() => {
    // A lesson from the database has no workspace task to match, so gating on taskItem drew
    // nothing while the slot count reported 108 available times.
    if (!reschedule || !rescheduleTarget) return []
    const staff = new Set(filters.staff)
    const blocks: { date: string; time: string; teachers: string[] }[] = []
    for (const date of rescheduleDates) {
      const byTime = new Map<string, string[]>()
      for (const slot of replacementSlots(date)) {
        if (staff.size) {
          const teacher = setup.teachers.find(item => item.values.name === slot.teacher)
          if (!teacher || !staff.has(teacher.id)) continue
        }
        byTime.set(slot.time, Array.from(new Set([...(byTime.get(slot.time) || []), slot.teacher])))
      }
      byTime.forEach((teachers, time) => blocks.push({ date, time, teachers }))
    }
    return blocks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reschedule, taskItem, rescheduleDates, filters.staff, data, groups, events, setup, externalOccurrences, today, reschedulePool, validationSetup])
  const resolveFamilySlots = useMemo(() => academyRescheduleAvailability({ setup, groups, events }, true), [setup, groups, events])
  // Preload every selected lesson for the visible week. Focus, drafts and Staff only change presentation.
  const familyOptions = useMemo(() => {
    const options = new Map<string, NonNullable<PreviewMakeup['booking']>[]>()
    if (!familyLessons.length || !makeups) return options
    if (!rescheduleConsumed.current && rescheduleDates[0] !== betaWeekStart(familyLessons[0].date)) return options
    const snapshot = expandPreviewCalendar(data, [...rescheduleDates, ...familyLessons.map(item => item.date)].sort().at(-1)!)
    for (const item of familyLessons) {
      const lesson: PreviewMakeup = { id: item.id, lessonId: item.id, studentId: item.student.id, enrollmentId: item.enrollmentId, date: item.date, duration: item.duration, program: item.program, teacher: item.teacher, service: item.enrollment.service }
      options.set(item.id, rescheduleDates.flatMap(date => date < today ? [] : familyLessonSlots(snapshot, makeups, lesson, date, resolveFamilySlots)).filter(slot => minutesOf(slot.time) >= startMinutes && minutesOf(slot.time) + item.duration <= endMinutes && !(slot.date === item.date && slot.time === item.time && slot.teacher === item.teacher)))
    }
    return options
  }, [data, makeups, familyLessons, rescheduleDates, today, resolveFamilySlots])
  const staffId = familyFocus ? familyStaff[familyFocus.id] ?? setup.teachers.find(teacher => teacher.values.name === familyFocus.teacher)?.id ?? '' : filters.staff[0] || ''
  const familyBlocks = new Map<string, { date: string; time: string; teachers: string[] }>()
  for (const slot of (familyFocus && familyOptions.get(familyFocus.id)) || []) {
    if (staffId && setup.teachers.find(teacher => teacher.id === staffId)?.values.name !== slot.teacher) continue
    const key = `${slot.date}|${slot.time}`
    const block = familyBlocks.get(key) || { date: slot.date, time: slot.time, teachers: [] }
    if (!block.teachers.includes(slot.teacher)) block.teachers.push(slot.teacher)
    familyBlocks.set(key, block)
  }
  useEffect(() => {
    const first = familyLessons[0]
    if (!first || rescheduleConsumed.current) return
    rescheduleConsumed.current = true
    setFocusDate(first.date)
    setWeek(betaWeekStart(first.date))
  }, [familyLessons])

  // The lesson may sit in a week the calendar is not showing; go there before looking for it.
  // A scoped week is a week: one day of it is not the family's week.
  useEffect(() => {
    if (!scope) return
    setDayMode(false)
    setPerspective('teacher')
  }, [scope])
  useEffect(() => {
    if (!reschedule || !taskItem) return
    setPerspective('service')
    setDayMode(true)
    const teacher = setup.teachers.find(item => item.values.name === taskItem.teacher)
    setFilters(current => ({ ...current, staff: teacher ? [teacher.id] : current.staff }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reschedule?.id, taskItem?.teacher])
  useEffect(() => {
    if (!initialReschedule || familyPlanning || rescheduleConsumed.current) return
    const date = initialReschedule.match(/(\d{4}-\d{2}-\d{2})$/)?.[1]
    if (date && !betaWeekDates(week).includes(date)) { setWeek(betaWeekStart(date)); setFocusDate(date) }
  }, [initialReschedule, week, familyPlanning])

  useEffect(() => {
    if (!initialReschedule || familyPlanning || reschedule || rescheduleConsumed.current) return
    // A lesson list names an occurrence `<enrollment>:calendar:<date>`; the grid names its own
    // sessions. Accept either reference so a handoff from the record always finds its lesson.
    const [enrollmentId, date] = initialReschedule.split(':calendar:')
    const match = visible.find(item => item.id === initialReschedule || (date && item.enrollmentId === enrollmentId && item.date === date))
    if (match) { rescheduleConsumed.current = true; setReschedule(match) }
    setPick(null)
    // The lesson may sit outside the visible week; the link still arrives, it just waits.
  }, [initialReschedule, visible, reschedule, familyPlanning])

  useEffect(() => {
    if (!selected || rescheduling || cancelTarget || message) return
    inspectorRef.current?.focus({ preventScroll: true })
    const close = () => { setSelected(null); blockRef.current?.focus({ preventScroll: true }) }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !(event.target instanceof Element && event.target.closest('[role="menu"]'))) close()
    }
    const outside = (event: PointerEvent) => {
      if (!inspectorRef.current?.contains(event.target as Node) && !blockRef.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', outside)
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', outside) }
  }, [selected, rescheduling, cancelTarget, message])

  // One wording for the lesson, used by the card and the candidate blocks alike.
  function lessonTitle(item: NonNullable<typeof taskItem>) {
    const enrollment = item.student.enrollments.find(entry => entry.program === item.program) || item.student.enrollments[0]
    return `${item.program}${enrollment?.level ? `, Level ${enrollment.level}` : ''}`
  }
  function dayShort(date: string) { return dayName(date) }
  /** "private" is a database value, not a thing a person says. */
  function serviceTypeLabel(value: string) {
    const label = value.replace(/-/g, ' ').trim()
    return label ? label.charAt(0).toUpperCase() + label.slice(1) : ''
  }
  /** Only kinds the data actually supports: the plan name or its absence, and a move. */
  function enrollmentKindLabel(item: { planName?: string; recurring?: boolean }) {
    if (/a\s*la\s*carte/i.test(item.planName || '')) return 'À la carte'
    if (item.recurring || /monthly/i.test(item.planName || '')) return 'Recurring'
    return ''
  }
  const timeShort = formatScheduleTime

  useEffect(() => {
    if (!reschedule || !taskItem) return
    const teacher = setup.teachers.find(item => item.values.name === taskItem.teacher)
    if (teacher) setFilters(current => ({ ...current, staff: [teacher.id] }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reschedule?.id, taskItem?.teacher])

  function replacementSlots(date: string): NonNullable<PreviewMakeup['booking']>[] {
    if (!reschedule || !rescheduleTarget || date < today) return []
    if (reschedule.seriesId && !currentMoveSource(reschedule, externalOccurrences || [])) return []
    const snapshot = expandPreviewCalendar(data, date)
    // Lessons from the database are the real occupancy; the document holds none of them.
    const conflicts = [
      ...betaCalendarOccurrences(snapshot, groups, events, [date]),
      ...(externalOccurrences || []).filter(item => item.date === date && item.status !== 'Cancelled'),
    ].filter(item => item.id !== reschedule.id && item.status !== 'Cancelled' && item.kind !== 'block')
    // The school's students live in the database, so the booking rules must be able to
    // see the lesson's own student or every slot is refused as "no longer in the academy".
    const knownStudent = reschedule.studentIds[0]
    const validationData = knownStudent && !snapshot.students.some(student => student.id === knownStudent)
      ? {
        ...snapshot,
        students: [...snapshot.students, {
          id: knownStudent,
          firstName: (reschedule.studentNames[0] || '').split(' ')[0] || '',
          lastName: (reschedule.studentNames[0] || '').split(' ').slice(1).join(' '),
          enrollments: [],
        } as unknown as (typeof snapshot.students)[number]],
      }
      : snapshot
    const busyLoad: BetaTeachingLoad[] = conflicts.map(item => ({ teacherId: item.teacherId, teacher: item.teacherName, date: item.date, time: item.start, duration: minutesOf(item.end) - minutesOf(item.start), studentId: item.studentIds[0] || '', room: item.room }))
    return times.filter(time => minutesOf(time) % 30 === 0).flatMap(time => {
      const duration = rescheduleTarget.duration
      if ((date === reschedule.date && time === reschedule.start) || minutesOf(time) + duration > endMinutes) return []
      const overlap = (item: CalendarOccurrence) => minutesOf(time) < minutesOf(item.end) && minutesOf(item.start) < minutesOf(time) + duration
      if (conflicts.some(item => overlap(item) && (item.studentIds.some(id => reschedule.studentIds.includes(id)) || (reschedule.room && (item.rooms || [item.room]).includes(reschedule.room))))) return []
      return betaAvailableTeachers(reschedulePool, { instrument: rescheduleTarget.program, duration }, date, time, busyLoad, rescheduleTarget.studentId)
        .filter(teacher => !conflicts.some(item => overlap(item) && ((item.teacherIds || []).includes(teacher.id) || (item.teacherNames || [item.teacherName]).includes(teacher.name))))
        .filter(teacher => !bookingReason({ data: validationData, setup: validationSetup, groups, occurrences: conflicts }, { id: reschedule.id, kind: 'lesson', title: reschedule.title, date, time, duration, teacherId: teacher.id, roomId: roomRecords(setup).find(room => room.name === reschedule.room)?.id || '', serviceId: reschedule.serviceId || '', studentIds: reschedule.studentIds, groupId: '', repeat: 'once', until: date, publicOnly: false, status: 'Scheduled' }, false))
        .map(teacher => ({ date, time, teacher: teacher.name, program: rescheduleTarget.program }))
    })
  }

  /** Temporary: when no slot is offered, say which rule refused the first candidate.
   *  Removed once the reschedule works on real data. */
  function rescheduleRejection(date: string): string {
    if (!reschedule || !rescheduleTarget) return 'No lesson selected.'
    if (reschedule.seriesId && !currentMoveSource(reschedule, externalOccurrences || [])) return calendarRefusal('Stale calendar revision')!.error
    const snapshot = expandPreviewCalendar(data, date)
    const conflicts = [
      ...betaCalendarOccurrences(snapshot, groups, events, [date]),
      ...(externalOccurrences || []).filter(item => item.date === date && item.status !== 'Cancelled'),
    ].filter(item => item.id !== reschedule.id && item.status !== 'Cancelled' && item.kind !== 'block')
    const knownStudent = reschedule.studentIds[0]
    const validationData = knownStudent && !snapshot.students.some(student => student.id === knownStudent)
      ? { ...snapshot, students: [...snapshot.students, { id: knownStudent, firstName: (reschedule.studentNames[0] || '').split(' ')[0] || '', lastName: '', enrollments: [] } as unknown as (typeof snapshot.students)[number]] }
      : snapshot
    const busyLoad: BetaTeachingLoad[] = conflicts.map(item => ({ teacherId: item.teacherId, teacher: item.teacherName, date: item.date, time: item.start, duration: minutesOf(item.end) - minutesOf(item.start), studentId: item.studentIds[0] || '', room: item.room }))
    const reasons: string[] = []
    let teacherTimes = 0
    for (const time of times.filter(value => minutesOf(value) % 30 === 0)) {
      if (minutesOf(time) + rescheduleTarget.duration > endMinutes) continue
      const teachers = betaAvailableTeachers(reschedulePool, { instrument: rescheduleTarget.program, duration: rescheduleTarget.duration }, date, time, busyLoad, rescheduleTarget.studentId)
      if (!teachers.length) continue
      teacherTimes += 1
      for (const teacher of teachers.slice(0, 3)) {
        const reason = bookingReason({ data: validationData, setup: validationSetup, groups, occurrences: conflicts }, { id: reschedule.id, kind: 'lesson', title: reschedule.title, date, time, duration: rescheduleTarget.duration, teacherId: teacher.id, roomId: roomRecords(setup).find(room => room.name === reschedule.room)?.id || '', serviceId: reschedule.serviceId || '', studentIds: reschedule.studentIds, groupId: '', repeat: 'once', until: date, publicOnly: false, status: 'Scheduled' }, false)
        if (!reason) return `${time}: a slot should exist (${teacher.name}) - length ${rescheduleTarget.duration}, service ${reschedule.serviceId || 'none'}.`
        if (reasons.length < 2) reasons.push(`${time} ${reason}`)
      }
      if (reasons.length >= 2) break
    }
    const facts = `length ${rescheduleTarget.duration} · ${rescheduleTarget.program} · service ${reschedule.serviceId || 'none'} · room ${reschedule.room || 'none'}`
    return reasons.length ? `${facts} · ${reasons.join(' | ')}` : `${facts} · no teacher has hours on ${date} (${teacherTimes} times had a teacher)`
  }

  function leaveReschedule() {
    const query = new URLSearchParams(window.location.search)
    if (familyPlanning && !done && draftCount && !window.confirm('Discard the proposed lesson changes?')) return
    // On the real calendar, leaving a reschedule means leaving the mode, not navigating
    // away - the calendar is already the page behind it.
    if (reschedule && !familyPlanning) { finishReschedule(); setNotice('Reschedule cancelled.'); return }
    if (onExit) { onExit(); return }
    if (query.get('backTo') === 'record') {
      const next = new URLSearchParams({ view: 'quick', section: 'enrollments' })
      if (query.get('account')) next.set('account', query.get('account')!)
      if (query.get('student')) next.set('student', query.get('student')!)
      window.location.assign(`/odeon-demo?${next}`)
      return
    }
    const next = new URLSearchParams({ screen: 'calendar' })
    if (query.get('scope')) next.set('scope', query.get('scope')!)
    window.location.assign(`/odeon-demo?${next}`)
  }

  function finishReschedule() {
    setReschedule(null); setSelected(null); setPick(null)
    requestAnimationFrame(() => {
      window.scrollTo(returnScroll.current.x, returnScroll.current.y)
      blockRef.current?.focus({ preventScroll: true })
    })
  }

  const studentOf = (id: string) => data.students.find(student => student.id === id)
  const selectedStudent = selected?.studentIds[0] ? studentOf(selected.studentIds[0]) : undefined
  const reviewedId = onCancelBooking && (selected?.kind === 'service' || selected?.kind === 'studio' || selected?.kind === 'rehearsal') ? selected.bookingId : undefined
  const [reviewed, setReviewed] = useState<{ selection: CalendarOccurrence; result: BookingReview }>()
  const cancelling = useRef(false)
  const review = !reviewedId ? 'unbilled' : reviewed && reviewed.selection === selected ? reviewed.result : 'checking'
  useEffect(() => {
    if (!reviewedId || !selected) return
    const controller = new AbortController()
    const finish = (result: BookingReview) => {
      if (!controller.signal.aborted) setReviewed({ selection: selected, result })
    }
    fetch('/api/academy/workspace?bookingReview=' + encodeURIComponent(reviewedId),
      { cache: 'no-store', signal: controller.signal })
      .then(async response => finish(response.ok ? readBookingReview(await response.json()) : 'unavailable'))
      .catch(() => finish('unavailable'))
    return () => controller.abort()
  }, [reviewedId, selected])

  const inspectorActions: { label: string; onSelect: () => void }[] = []
  if (selectedStudent) {
    const contactId = selectedStudent.communicationContactId
    inspectorActions.push(
      { label: 'Send SMS', onSelect: () => setMessage({ contactId, channel: 'sms' }) },
      { label: 'Send email', onSelect: () => setMessage({ contactId, channel: 'email' }) },
    )
  }
  if (onPrivateMakeups && selected?.kind === 'lesson' && selected.enrollmentId && externalIds.has(selected.id)
    && selected.serviceType === 'private' && selected.studentIds.length <= 1) {
    const enrollment = selected.enrollmentId
    inspectorActions.push({ label: 'Makeups', onSelect: () => {
      setSelected(null)
      onPrivateMakeups(enrollment, (date, id) => {
        setBookedMakeup(id)
        setFocusDate(date)
        setWeek(betaWeekStart(date))
      })
    } })
  }
  if (selected?.kind === 'lesson' && selected.status === 'Scheduled' && !selected.privateMakeup) {
    const group = selected.studentIds.length > 1
    inspectorActions.push(
      { label: group ? 'Reschedule whole session' : 'Reschedule lesson', onSelect: () => {
        returnScroll.current = { x: window.scrollX, y: window.scrollY }
        setReschedule(selected)
      } },
      { label: group ? 'Cancel whole session' : 'Cancel lesson', onSelect: () => { setRequestedBy(''); setCancelTarget(selected) } },
    )
  }
  if (onOpenEvent && selected?.kind === 'event' && selected.eventId && externalIds.has(selected.id)) {
    const id = selected.eventId
    inspectorActions.push({ label: 'Open event', onSelect: () => onOpenEvent(id) })
  }
  if (selected?.bookingId) {
    const bookingId = selected.bookingId
    if (isStaffDuty(selected.kind)) inspectorActions.push({ label: 'Edit duty series', onSelect: () => {
      const existing = data.calendarBookings?.find(item => item.id === bookingId)
      if (existing) { setBooking({ date: existing.date, time: existing.time, duration: existing.duration, existing }); setSelected(null) }
    } })
    if (review === 'unbilled') inspectorActions.push({ label: isStaffDuty(selected.kind) ? 'Cancel duty series' : selected.kind === 'block' ? 'Remove block' : 'Cancel booking', onSelect: () => {
      if (reviewedId && onCancelBooking) {
        if (cancelling.current) return
        cancelling.current = true
        void onCancelBooking(bookingId).then(saved => {
          if (saved) setSelected(current => current?.bookingId === bookingId ? null : current)
          else setNotice('Couldn’t confirm the cancellation. Reload Calendar.')
        }).catch(() => setNotice('Couldn’t confirm the cancellation. Reload Calendar.'))
          .finally(() => { cancelling.current = false })
        return
      }
      if (configuredBlocks(setup).some(item => item.id === bookingId)) onSetup({ ...setup, resourceBlocks: setup.resourceBlocks.filter(item => item.id !== bookingId) })
      else onApply(current => ({ ...current, calendarBookings: current.calendarBookings?.map(item => item.id === bookingId ? { ...item, status: 'Cancelled' } : item) }))
      setSelected(null); setNotice('Booking removed; resources released.')
    } })
  }
  const inspectedAttendance = selected?.kind === 'lesson' && selected.status !== 'Cancelled' ? (selected.participantLessonIds || []).flatMap(id => {
    const lesson = expanded.lessons.find(item => item.id === id)
    const student = expanded.students.find(item => item.enrollments.some(enrollment => enrollment.id === lesson?.enrollmentId))
    return lesson && student ? [{ lesson, name: `${student.firstName} ${student.lastName}` }] : []
  }) : []
  const inspectedCancellation = expanded.lessons.find(item => item.id === selected?.participantLessonIds?.[0])?.cancellation

  async function cancelOccurrence() {
    const target = cancelTarget || selected
    if (!target) return
    if (externalIds.has(target.id) && onLessonCorrection) {
      if (financialReview && !requestedBy) return
      const error = await onLessonCorrection({ occurrenceId: target.id, initiator: financialReview && requestedBy ? requestedBy : undefined, status: 'cancelled', reason: cancelReason, credit: cancelCredit, charge: cancelCharge })
      if (error === undefined) return
      if (error) { setNotice(error); return }
      setNotice(`Cancelled ${target.title} on ${dayName(target.date)} · ${cancelReason}`)
      setCancelTarget(null); setSelected(null)
      return
    }
    onApply(current => changeSessionOccurrence(expandPreviewCalendar(current, target.date), target.id, {
      status: 'Cancelled',
      cancellation: { reason: cancelReason, credited: cancelCredit, charged: cancelCharge, at: new Date().toISOString() },
    }))
    setNotice(`Cancelled ${target.title} on ${dayName(target.date)} · ${cancelReason}${cancelCredit ? ' · make-up credited' : ' · no make-up'}${cancelCharge ? ' · charged' : ' · not charged'}`)
    setCancelTarget(null); setSelected(null)
  }

  function availableMove(booking: NonNullable<PreviewMakeup['booking']>) {
    return replacementSlots(booking.date).some(slot => slot.time === booking.time && slot.teacher === booking.teacher)
  }

  async function applyReschedule(booking: NonNullable<PreviewMakeup['booking']>) {
    if (!reschedule || !availableMove(booking)) return 'Choose an available lesson time.'
    const original = reschedule
    if (externalIds.has(original.id) && onLessonCorrection) {
      const error = await onLessonCorrection({ occurrenceId: original.id, status: 'confirmed', date: booking.date, time: booking.time, teacher: booking.teacher })
      if (error !== null) return error
      setNotice(`Moved ${original.title} to ${dayName(booking.date)} at ${booking.time}.`)
      finishReschedule()
      return null
    }
    onApply(current => {
      const snapshot = expandPreviewCalendar(current, original.date > booking.date ? original.date : booking.date)
      return changeSessionOccurrence(snapshot, original.id, { date: booking.date, time: booking.time, teacher: booking.teacher })
    })
    setNotice(`Moved ${original.title} to ${dayName(booking.date)} at ${booking.time}.`)
    finishReschedule()
    return null
  }

  function saveFamilyMoves() {
    if (!familyFocus || !makeups || !onDemoChange || !rescheduleAccount || !draftCount) return
    try {
      const through = [...familyLessons.map(item => item.date), ...Object.values(moves).map(item => item.date)].sort().at(-1)!
      const result = commitFamilyMovesWithRooms(expandPreviewCalendar(data, through), makeups, rescheduleAccount, moves, resolveFamilySlots)
      const summary = familyLessons.flatMap(item => {
        const move = moves[item.id]
        if (!move) return []
        const room = result.data.lessons.find(lesson => lesson.id === item.id)?.room || result.state.items.find(lesson => lesson.id === item.id)?.booking?.room
        return [{ title: `${item.student.firstName} · ${lessonTitle(item)}`, when: `${dayShort(move.date)} · ${timeShort(move.time)}`, teacher: move.teacher, room }]
      })
      onDemoChange(result.data, result.state)
      setFamilyError('')
      setDone(summary)
    } catch (error) {
      setFamilyError(error instanceof Error ? error.message : 'Unable to reschedule lessons.')
    }
  }

  const bookingContext = { data: expanded, setup, groups, occurrences, audience: 'staff' as const }
  const slots = roomRecords(setup)
  function defaults(date: string, time: string, resourceId?: string): BookingPrefill {
    return { date, time, duration: 30, source: resourceId && resourceId !== 'Unassigned' ? perspective : undefined,
      teacherId: perspective === 'teacher' && resourceId && resourceId !== 'Unassigned' ? resourceId : undefined,
      roomId: perspective === 'room' ? slots.find(room => room.name === resourceId)?.id : undefined,
      serviceId: perspective === 'service' ? setup.services.find(service => service.values.name === resourceId)?.id : undefined }
  }
  function closeBooking() { setBooking(null); onBookingClose?.() }
  function bookSlot(date: string, time: string, resourceId?: string, duration = 30) {
    if (!canCreateBookings) return
    const initial = { ...defaults(date, time, resourceId), duration }
    if (sharedBooking?.openBooking) sharedBooking.openBooking(initial)
    else setBooking(initial)
    setSelected(null)
  }
  function slotReason(date: string, time: string, resourceId: string, duration = 30) {
    if (!resourceId) return null // Overview selection opens resource choice; it does not promise availability.
    const initial = defaults(date, time, resourceId)
    const base: CalendarBooking = { id: 'availability-probe', kind: 'studio', title: '', date, time, duration, serviceId: initial.serviceId || '', teacherId: initial.teacherId || '', roomId: initial.roomId || '', studentIds: [], groupId: '', repeat: 'once', until: date, publicOnly: false, status: 'Scheduled' }
    if (perspective === 'room') return bookingReason(bookingContext, base, false)
    if (perspective === 'teacher') {
      const reason = bookingReason(bookingContext, base, false)
      if (reason) return reason
      if (!slots.some(room => !bookingReason(bookingContext, { ...base, roomId: room.id }, false))) return 'No suitable room is available for this teacher.'
      return null
    }
    const service = setup.services.find(item => item.id === initial.serviceId)
    if (!service) return 'Choose a configured service.'
    const isSpace = ['room', 'rehearsal', 'event'].includes(service.values.bookingKind)
    for (const room of slots) {
      if (isSpace && !bookingReason(bookingContext, { ...base, kind: service.values.bookingKind === 'room' ? 'studio' : service.values.bookingKind as 'rehearsal' | 'event', roomId: room.id }, false)) return null
      if (!isSpace) for (const teacher of academyTeachers.filter(item => item.instruments.includes(service.values.name === 'Voice & Vocals' ? 'Voice' : service.values.name === 'Band' ? 'Band Program' : service.values.name))) {
        if (!bookingReason(bookingContext, { ...base, kind: 'lesson', teacherId: teacher.id, roomId: room.id }, false)) return null
      }
    }
    return 'No suitable teacher and room combination is available.'
  }

return (
    <PageContainer><div style={{ position: 'relative', minWidth: 0, background: colors.background, color: colors.text, display: 'flex', flexDirection: 'column', fontFamily: typography.fontSans }}>
      <PageHeader density="compact" singleLine
        onBack={rescheduling ? leaveReschedule : undefined}
        backLabel={backLabel}
        title={familyPlanning ? 'Reschedule together' : rescheduleLesson ? `Rescheduling ${rescheduleLesson.student.firstName}'s lesson` : 'Academy calendar'}
        subtitle={rescheduling ? `${familyPlanning ? familyBlocks.size : candidateBlocks.length} available times this week` : `${dayMode ? dayName(focusDate) : `${dayName(dates[0])} – ${dayName(dates[dates.length - 1])}`} · ${visible.filter(item => dates.includes(item.date)).length} scheduled`}
        right={familyPlanning ? <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
            <ConfirmActionButton disabled={!draftCount || Boolean(done)} loadingLabel="Rescheduling lessons" onClick={saveFamilyMoves}>Confirm {draftCount} of {familyLessons.length} changes</ConfirmActionButton>
            <Button variant="secondary" onClick={leaveReschedule}>Cancel</Button>
          </div> : reschedule && rescheduleLesson
          ? <div style={{ display: 'flex', gap: spacing.sm, alignItems: 'center' }}>
            <Button disabled={!pick || Boolean(working) || !availableMove(pick)} onClick={async () => {
              if (!pick || working) return
              setWorking('Rescheduling lesson…')
              try {
                const message = await applyReschedule(pick)
                if (message === undefined) return
                if (message) { setNotice(message); return }
                setDone([{ title: lessonTitle(rescheduleLesson), when: `${dayShort(pick.date)} · ${timeShort(pick.time)}`, teacher: pick.teacher }])
              } finally {
                setWorking('')
              }
            }}>{working ? 'Rescheduling lesson…' : 'Confirm changes'}</Button>
            <Button variant="secondary" onClick={leaveReschedule}>Cancel</Button>
          </div>
          : canCreateBookings && <div style={{ display: 'flex', alignItems: 'flex-end', gap: spacing.md, flexWrap: 'wrap' }}><Button style={{ whiteSpace: 'nowrap' }} onClick={() => bookSlot(focusDate, '15:00')}><Plus size={16} />Add booking</Button></div>} />

      {familyPlanning && (!familyFocus || familyError) && <Notice variant="error">{familyError || 'These lessons are unavailable. Return to the record and select two to four scheduled lessons.'}</Notice>}
      {rescheduling && reschedule && dates.reduce((total, date) => total + replacementSlots(date).length, 0) === 0 && <Notice variant="error">{rescheduleRejection(dates.find(date => date >= today) || dates[0])}</Notice>}
      {/* A failed confirm used to report at the foot of the page, below the grid and past the
          fold, which read as nothing happening. While rescheduling it belongs under the button. */}
      {working && <Notice variant="info">{working}</Notice>}
      {rescheduling && notice && <Notice variant="error" onDismiss={() => setNotice('')}>{notice}</Notice>}
      <div>
      <div style={{ display: rescheduling ? 'none' : 'flex', alignItems: 'center', gap: spacing.md, padding: '0 0 10px', flexWrap: 'wrap' }}>
        {/* The label carries the grouping, so the range toggle can sit alongside it rather than
            being pushed to the far edge of the row. */}
        <span style={{ ...typography.label, color: colors.textSecondary, whiteSpace: 'nowrap' }}>View by</span>
        <Tabs<CalendarPerspective> variant="prominent" controlSize="toolbar" ariaLabel="View by" activeKey={perspective} onChange={view => { setPerspective(view); setSelected(null) }} items={[{ key: 'teacher', label: 'Teacher' }, { key: 'room', label: 'Room' }, { key: 'service', label: 'Service' }]} />
        {/* Day and Week are view types, so they sit with the other view control rather than in the date row. */}
        {!rescheduling && <div style={{ marginLeft: spacing.lg }}>
          <Tabs<'Day' | 'Week'> variant="prominent" controlSize="toolbar" ariaLabel="Calendar range" activeKey={dayMode ? 'Day' : 'Week'} onChange={range => { setDayMode(range === 'Day'); setSelected(null) }} items={[{ key: 'Day', label: 'Day' }, { key: 'Week', label: 'Week' }]} />
        </div>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md, padding: '0 0 10px', flexWrap: 'wrap' }}>
        {!rescheduling && (mobile ? <Button size="toolbar" variant="secondary" aria-haspopup="dialog" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(true)}>Filters{filterCount > 0 ? ` (${filterCount})` : ''}</Button> : <>
        {!reschedule && !scope && <>
                  <CalendarFilter highlighted={perspective === 'teacher'} label="Staff" options={calendarResources('teacher', setup, occurrences)} value={filters.staff} onChange={staff => setFilters(current => ({ ...current, staff }))} />
                  <CalendarFilter highlighted={perspective === 'room'} label="Room" options={calendarResources('room', setup, occurrences)} value={filters.room} onChange={room => setFilters(current => ({ ...current, room }))} />
                  <CalendarFilter highlighted={perspective === 'service'} label="Service" options={calendarResources('service', setup, occurrences)} value={filters.service} onChange={service => setFilters(current => ({ ...current, service }))} />
                  <Checkbox compact label="Show unavailable time" checked={showUnavailable} onChange={event => setShowUnavailable(event.target.checked)} />
                  <Checkbox compact label={columnFilterLabel} checked={hideUnavailableColumns} onChange={event => setHideUnavailableColumns(event.target.checked)} />
        </>}
                </>)}
        <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap', marginRight: 'auto' }}>
          {rescheduling && <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexShrink: 0 }}>
            <span style={{ ...typography.bodySmall, color: colors.textSecondary, whiteSpace: 'nowrap' }}>Staff:</span>
            <Select aria-label="Reschedule staff" controlSize="toolbar" value={staffId} onChange={event => { const id = event.target.value; if (familyFocus) setFamilyStaff(current => ({ ...current, [familyFocus.id]: id })); else { setFilters(current => ({ ...current, staff: id ? [id] : [] })); setPick(null) } }}>
              <option value="">All staff</option>
              {calendarResources('teacher', setup, occurrences).map(resource => <option key={resource.id} value={resource.id}>{resource.name}</option>)}
            </Select>
          </div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap', marginLeft: 'auto' }}>
          <ControlButton kind="icon" aria-label={`Previous ${dayMode && !rescheduling ? 'day' : 'week'}`} onClick={() => { const next = betaShiftDate(focusDate, dayMode && !rescheduling ? -1 : -7); setFocusDate(next); setWeek(betaWeekStart(next)); setSelected(null) }}><ChevronLeft size={18} /></ControlButton>
          <ControlButton kind="icon" aria-label={`Next ${dayMode && !rescheduling ? 'day' : 'week'}`} onClick={() => { const next = betaShiftDate(focusDate, dayMode && !rescheduling ? 1 : 7); setFocusDate(next); setWeek(betaWeekStart(next)); setSelected(null) }}><ChevronRight size={18} /></ControlButton>
          <div style={{ width: 132 }}><Input type="date" aria-label="Calendar date" value={focusDate} style={{ minHeight: 32, padding: `${spacing.xs} ${spacing.sm}`, fontSize: typography.sizeSm }} onChange={event => { if (event.target.value) { setFocusDate(event.target.value); setWeek(betaWeekStart(event.target.value)); setSelected(null) } }} /></div>
          {/* Today is a jump back, not a third step: apart from the arrows, and inert when here. */}
          <Button size="sm" variant="secondary" disabled={onToday} onClick={() => { setWeek(betaWeekStart(today)); setFocusDate(today) }}>Today</Button>
        </div>
      </div>
      {mobile && <SlidePanel isOpen={filtersOpen} onClose={() => setFiltersOpen(false)} width="min(100vw, 420px)" ariaLabel="Calendar filters">
        <SlidePanelHeader title="Calendar filters" onClose={() => setFiltersOpen(false)} />
        <div style={{ padding: spacing.lg, display: 'flex', flexDirection: 'column', gap: spacing.lg, overflowY: 'auto' }}>
          {(['staff', 'room', 'service'] as const).map(field => <fieldset key={field} style={{ border: 0, padding: 0, margin: 0 }}><legend style={{ fontWeight: typography.weightSemibold }}>{field === 'staff' ? 'Staff' : field === 'room' ? 'Room' : 'Service'}</legend>
            <Checkbox compact label={`All ${field}`} checked={!filters[field].length} onChange={() => setFilters(current => ({ ...current, [field]: [] }))} />
            {calendarResources(field === 'staff' ? 'teacher' : field, setup, occurrences).map(option => <Checkbox compact key={option.id} label={option.name} checked={filters[field].includes(option.id)} onChange={() => setFilters(current => ({ ...current, [field]: current[field].includes(option.id) ? current[field].filter(id => id !== option.id) : [...current[field], option.id] }))} />)}
          </fieldset>)}
          <Checkbox compact label="Show unavailable time" checked={showUnavailable} onChange={event => setShowUnavailable(event.target.checked)} />
          <Checkbox compact label={columnFilterLabel} checked={hideUnavailableColumns} onChange={event => setHideUnavailableColumns(event.target.checked)} />
          <Button onClick={() => setFiltersOpen(false)}>Done</Button>
        </div>
      </SlidePanel>}
      {scopeSummary && !rescheduling && <div role="status" style={{ display: 'flex', alignItems: 'center', gap: spacing.lg, flexWrap: 'wrap', padding: '0 0 10px', ...typography.bodySmall, color: colors.textSecondary }}>
        <span>Viewing: <strong style={{ color: colors.text }}>{scopeSummary.name}</strong></span>
        {scopeSummary.lessons.length > 0 && <span>Lessons: <span style={{ color: colors.text }}>{scopeSummary.lessons.join(', ')}</span></span>}
        {scopeSummary.teachers.length > 0 && <span>Teachers: <span style={{ color: colors.text }}>{scopeSummary.teachers.join(', ')}</span></span>}
        <button type="button" onClick={() => { setScope(null); const url = new URL(window.location.href); url.searchParams.delete('scope'); window.history.replaceState(window.history.state, '', url) }} style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', color: colors.teal, font: 'inherit' }}>clear {scope?.kind === 'family' ? 'family' : 'student'} view</button>
      </div>}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: rescheduling ? spacing.lg : 0, flexDirection: mobile && rescheduling ? 'column' : 'row', minWidth: 0 }}>
        {familyFocus && <aside style={{ width: mobile ? '100%' : 232, flexShrink: 0 }}>
          <FamilyRescheduleCards items={familyLessons} activeId={familyFocus.id} moves={moves} onFocus={item => setFocusedLesson(item.id)} onClear={id => {
            setMoves(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)))
            setFamilyError('')
          }} />
        </aside>}
              {reschedule && rescheduleLesson && <aside aria-label="Rescheduling" style={{ position: 'sticky', top: 0, alignSelf: 'flex-start', width: 232, flexShrink: 0, display: 'grid', gap: spacing.md }}>
        <div style={{ display: 'grid', gap: 2, padding: spacing.md, background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: radius.lg }}>
          <strong style={{ fontSize: typography.sizeSm }}>{lessonTitle(rescheduleLesson)}</strong>
          <span style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>{dayShort(reschedule.date)} · {timeShort(reschedule.start)}</span>
          <span style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>w/ {reschedule.teacherName || rescheduleLesson.teacher}</span>
        </div>
        {pick && <div style={{ display: 'grid', gap: 2, padding: spacing.md, background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: radius.lg }}>
          <span style={{ fontSize: typography.sizeSm, opacity: 0.75 }}>Reschedule to:</span>
          <strong style={{ fontSize: typography.sizeSm }}>{lessonTitle(rescheduleLesson)}</strong>
          <span style={{ fontSize: typography.sizeSm }}>{dayShort(pick.date)} · {timeShort(pick.time)}</span>
          <span style={{ fontSize: typography.sizeSm }}>w/ {pick.teacher}</span>
        </div>}
      </aside>}
        <div ref={scheduleRef} style={{ flex: 1, minWidth: 0, width: mobile && rescheduling ? '100%' : undefined }}><CalendarTimeGrid dates={gridColumns.map(column => column.id)} times={times} label="Academy schedule" minimumColumnWidth={familyPlanning && draftCount ? 220 : rescheduling ? 150 : allWeek ? 240 : 180} slotHeight={30} maxHeight="72vh" initialScrollTime={initialScroll}
        renderDayHeading={id => { const column = gridColumns.find(item => item.id === id)!; const teacher = perspective === 'teacher' ? setup.teachers.find(item => item.id === column.resource.id) : undefined; const [firstName, ...lastName] = column.resource.name.split(' '); return <><span>{!dayMode && !rescheduling ? betaWeekdayName(column.date) : rescheduling ? '' : dayName(column.date)}</span><strong style={{ fontSize: typography.sizeSm, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>{teacher && <Avatar firstName={firstName} lastName={lastName.join(' ')} size={26} src={teacher.values.photo || teacher.values.avatar_url || teacher.values.image || undefined} />}{dayMode && !rescheduling ? column.resource.name : dayName(column.date)}</strong></> }}
        renderDay={id => {
          const column = gridColumns.find(item => item.id === id)!
          const items = (rescheduling ? occurrences : visible).filter(item => item.date === column.date && (!column.resource.id || calendarResourceIds(item, perspective, setup).includes(column.resource.id)))
          const layout = placeCalendarBlocks(items.map(item => ({ item, time: item.start, duration: minutesOf(item.end) - minutesOf(item.start), booked: true })), startMinutes)
          const focus = familyFocus || taskItem || databaseFocus
          const options = (familyPlanning ? [...familyBlocks.values()] : candidateBlocks).filter(block => block.date === column.date)
          const origin = taskItem || databaseFocus
          const originals = familyPlanning ? familyLessons : origin && reschedule ? [{ ...origin, date: reschedule.date, time: reschedule.start }] : []
          const foreground = originals.flatMap(lesson => {
            const color = familyPlanning ? familyColor(lesson) : singleColor
            const title = familyPlanning ? `${lesson.student.firstName} · ${lessonTitle(lesson)}` : lessonTitle(lesson)
            const draft = familyPlanning ? moves[lesson.id] : pick
            const isFocused = focus?.id === lesson.id
            return [
              ...(lesson.date === column.date && (!familyPlanning || isFocused) ? [{ key: `origin:${lesson.id}`, kind: 'origin' as const, time: lesson.time, duration: lesson.duration, booked: true, title, teachers: [lesson.teacher], color, muted: Boolean(draft), lessonId: lesson.id }] : []),
              ...(draft?.date === column.date ? [{ key: `draft:${lesson.id}`, kind: 'draft' as const, time: draft.time, duration: lesson.duration, booked: true, title, teachers: [...new Set([draft.teacher, ...(isFocused ? options.find(option => option.time === draft.time)?.teachers || [] : [])])], color, teacher: draft.teacher, compactName: familyPlanning && !isFocused ? lesson.student.firstName : undefined, lessonId: lesson.id }] : []),
            ]
          })
          const candidates = focus ? options.filter(option => !foreground.some(card => card.kind === 'draft' && card.lessonId === focus.id && card.time === option.time)).map(option => ({ key: `option:${focus.id}:${option.time}`, kind: 'option' as const, time: option.time, duration: focus.duration, booked: false, title: lessonTitle(focus), teachers: option.teachers, lessonId: focus.id })) : []
          const placed = placeCalendarBlocks([...foreground, ...candidates].filter(card => minutesOf(card.time) >= startMinutes && minutesOf(card.time) < endMinutes), startMinutes).blocks
          // Only cards in the same overlapping run share width. Grey occupancy stays behind them.
          const runs: { end: number; lanes: number; cards: typeof placed }[] = []
          for (const card of placed) {
            const end = card.row + card.duration / 15
            const last = runs.at(-1)
            if (!last || card.row >= last.end) runs.push({ end, lanes: card.lane + 1, cards: [card] })
            else { last.cards.push(card); last.end = Math.max(last.end, end); last.lanes = Math.max(last.lanes, card.lane + 1) }
          }
          const occupiedRows = new Set(layout.blocks.flatMap(block => Array.from({ length: Math.max(1, block.duration / 15) }, (_, step) => block.row + step)))
          return <div className={calendarStyles.daySlots} data-resource-column={column.resource.id} data-resource-date={column.date} style={{ gridTemplateRows: `repeat(${rows}, var(--calendar-slot-height))`, gridTemplateColumns: `repeat(${layout.lanes}, minmax(0, 1fr))` }}>
            {times.filter((_, index) => index % 2 === 0).map(time => {
              const index = times.indexOf(time)
              const reason = rescheduling ? 'Not available' : slotReason(column.date, time, column.resource.id)
              const occupied = occupiedRows.has(index)
              const active = drawing.current?.column === id && drawEnd && minutesOf(time) >= Math.min(minutesOf(drawing.current.time), minutesOf(drawEnd)) && minutesOf(time) <= Math.max(minutesOf(drawing.current.time), minutesOf(drawEnd))
              return <button key={time} type="button" disabled={Boolean(reason)} title={reason || undefined} data-unavailable={Boolean(reason) || undefined} data-available={reason ? undefined : time} aria-label={`${reason ? 'Unavailable' : 'Book'} ${column.resource.name}, ${column.date} at ${time}`} className={reason ? undefined : calendarStyles.bookableSlot} style={{ gridRow: `${index + 1} / span 2`, gridColumn: '1 / -1', border: reason ? 0 : '1.5px dotted transparent', borderRadius: reason ? 0 : 5, background: occupied || rescheduling ? undefined : reason && showUnavailable ? colors.border : active ? colors.surfaceMuted : undefined, opacity: 1, margin: 0, padding: 0, cursor: reason ? 'not-allowed' : mobile ? 'default' : 'crosshair', touchAction: 'pan-x pan-y' }} onPointerDown={event => { if (mobile || event.pointerType === 'touch' || event.button !== 0 || reason || rescheduling) return; drawing.current = { date: column.date, time, resource: column.resource.id, column: id }; setDrawEnd(time) }} onPointerEnter={() => { if (!mobile && drawing.current?.column === id) setDrawEnd(time) }} onPointerUp={event => {
                if (mobile || event.pointerType === 'touch') return
                const start = drawing.current
                if (!start || start.column !== id) return
                const from = clock(Math.min(minutesOf(start.time), minutesOf(time)))
                const duration = Math.abs(minutesOf(time) - minutesOf(start.time)) + 30
                const invalid = slotReason(start.date, from, start.resource, duration)
                if (!invalid) bookSlot(start.date, from, start.resource, duration)
                else setNotice(invalid)
                drawing.current = null; setDrawEnd(null)
                }} onClick={event => { if (reason) return; if (event.detail === 0) bookSlot(column.date, time, column.resource.id) }} />
            })}
            {runs.flatMap(({ lanes, cards }) => cards.map(card => {
              const when = `${dayShort(column.date)} · ${timeShort(card.time)}`
              const position = { gridRow: `${card.row + 1} / span ${Math.ceil(card.duration / 15)}`, gridColumn: '1 / -1', width: `calc(${100 / lanes}% - 6px)`, marginLeft: `calc(${card.lane * 100 / lanes}% + 3px)`, boxSizing: 'border-box' as const, justifySelf: 'start' as const, minHeight: 0 }
              if (card.kind === 'origin') return <CalendarBookingBlock key={card.key} data-origin data-reschedule-lesson={card.lessonId} title={card.title} detailed style={{ ...position, ...card.color, gridTemplateColumns: 'minmax(0, 1fr)', background: card.muted ? `color-mix(in srgb, var(--calendar-student-surface) 40%, ${colors.surface})` : 'var(--calendar-student-surface)', color: 'var(--calendar-student-text)', border: '1px solid var(--calendar-student-border)', zIndex: 2, display: 'grid', gap: 1, alignContent: 'center', overflow: 'hidden', fontSize: 11, lineHeight: '14px' }}>
                <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{card.title}</strong><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{when}</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>w/ {card.teachers[0]}</span>
              </CalendarBookingBlock>
              const choose = (teacher: string) => {
                if (!teacher || !focus || card.lessonId !== focus.id) return
                const booking = { date: column.date, time: card.time, teacher, program: focus.program }
                if (familyFocus) { setMoves(previous => ({ ...previous, [familyFocus.id]: booking })); setFamilyError('') }
                else setPick(booking)
              }
              const picked = card.kind === 'draft'
              return <BookableSlot key={card.key} title={card.title} when={when} teachers={card.teachers} selectedTeacher={picked ? card.teacher : undefined} picked={picked} compactName={picked ? card.compactName : undefined} constrainText
                teacherLabel={`Teacher for ${when}`} style={{ ...position, ...(picked ? card.color : {}), zIndex: picked ? 3 : 2 }}
                onPick={() => { if (card.teachers.length === 1) choose(card.teachers[0]) }} onChooseTeacher={choose} />
            }))}
            {layout.blocks.map(({ item, row, duration, lane }) => {
              if (rescheduling) {
                if (reschedule?.id === item.id || (item.participantLessonIds?.length && item.participantLessonIds.every(id => familyLessons.some(lesson => lesson.id === id)))) return null
                return <div key={item.id} aria-hidden title="Not available" style={{ gridRow: `${row + 1} / span ${duration / 15}`, gridColumn: '1 / -1', background: colors.border, borderRadius: 5, cursor: 'not-allowed', zIndex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-start', gap: 1, padding: '2px 6px', fontSize: 11, lineHeight: '14px', color: colors.textMuted, opacity: 0.8 }}>
                  <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</strong>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.studentNames.join(', ') || item.teacherName}</span>
                </div>
              }
              const inScope = Boolean(scopeStudents && item.studentIds.some(id => scopeStudents.has(id)))
              // Scoped: the family's lessons take the column and everything else becomes a bar without text,
              // so the week stays legible instead of splitting each day into a dozen unreadable lanes.
              if (scopeStudents && !inScope) return <div key={item.id} aria-hidden style={{ gridRow: `${row + 1} / span ${duration / 15}`, gridColumn: lane + 1, background: colors.textSecondary, opacity: 0.18, borderRadius: 4, zIndex: 1 }} />
              return <CalendarBookingBlock key={item.id} interactive detailed blocked={item.kind === 'block'} data-booking-id={item.id} data-scoped={inScope || undefined} data-cancelled={item.status === 'Cancelled' || undefined} aria-label={`${item.status === 'Cancelled' ? 'Cancelled · ' : ''}${item.rescheduled ? 'Moved · ' : ''}${item.title}, ${item.studentNames.join(', ') || item.teacherName}, ${item.date} ${item.start}–${item.end}`} aria-haspopup="dialog" aria-expanded={selected?.id === item.id} title={item.status === 'Cancelled' ? 'Cancelled lesson' : undefined} style={{ gridRow: `${row + 1} / span ${duration / 15}`, gridColumn: '1 / -1', zIndex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-start', ...(scopeStudents && inScope ? { gridColumn: '1 / -1', zIndex: 3, outline: `1.5px solid ${colors.border}` } : {}), ...calendarServiceStyle(item), ...(item.status === 'Cancelled' ? { borderStyle: 'dashed', opacity: 0.65 } : {}) }} onClick={event => {
                if (rescheduling) return
                blockRef.current = event.currentTarget
                const bounds = event.currentTarget.getBoundingClientRect()
                setAnchor({ top: Math.max(12, Math.min(bounds.top, window.innerHeight - 470)), left: Math.max(12, Math.min(bounds.right + 8, window.innerWidth - inspectorWidth - 12)) })
                setSelected(item)
              }}>
                <strong style={{ textDecoration: item.status === 'Cancelled' ? 'line-through' : undefined }}>{item.title}{item.rescheduled && <span aria-hidden="true" title="Moved from its scheduled day" style={{ marginLeft: 4, opacity: 0.75 }}>↻</span>}</strong><span>{item.studentNames.join(', ') || item.teacherName}</span><span>{formatScheduleTime(item.start)} · {item.room || (isStaffDuty(item.kind) ? setup.locations.find(location => location.id === item.locationId)?.values.name : item.teacherName)}</span>
              </CalendarBookingBlock>
            })}
          </div>
        }} />
        </div>
      </div>
      </div>

      {done && <Modal isOpen size="sm" ariaLabel={done.length === 1 ? "Lesson rescheduled" : "Lessons rescheduled"} onClose={() => setDone(null)}>
        <ModalHeader title={done.length === 1 ? "Lesson rescheduled" : "Lessons rescheduled"} onClose={() => setDone(null)} />
        <ModalBody>
          {done.map((entry, index) => <div key={index} style={{ display: 'grid', gap: spacing.xs, marginBottom: spacing.md }}>
            <strong style={{ ...typography.body }}>{entry.title}</strong>
            <span style={{ ...typography.body }}>{entry.when}</span>
            <span style={{ ...typography.body, color: colors.textSecondary }}>w/ {entry.teacher}{entry.room ? ` · ${entry.room}` : ''}</span>
          </div>)}
        </ModalBody>
        <ModalFooter><Button onClick={() => setDone(null)}>Close</Button></ModalFooter>
      </Modal>}

      {cancelTarget && (
        <Modal isOpen size="sm" ariaLabel="Cancel lesson" onClose={() => setCancelTarget(null)}>
          <ModalHeader title={cancelTarget.studentIds.length > 1 ? 'Cancel whole session' : 'Cancel this lesson'} onClose={() => setCancelTarget(null)} />
          <ModalBody>
            <div style={{ display: 'grid', gap: spacing.md }}>
              <p style={{ margin: 0, color: colors.textSecondary, fontSize: typography.sizeSm }}>
                {cancelTarget.title} · {dayName(cancelTarget.date)} · {cancelTarget.start}–{cancelTarget.end} · {cancelTarget.studentNames.join(', ') || cancelTarget.teacherName}
              </p>
              {financialReview && externalIds.has(cancelTarget.id) && (
                <Select label="Who requested the cancellation?" required value={requestedBy} onChange={event => setRequestedBy(event.target.value as typeof requestedBy)}>
                  <option value="" disabled>Choose one</option>
                  <option value="family">Family</option>
                  <option value="teacher">Teacher</option>
                  <option value="school">School</option>
                </Select>
              )}
              <Select label="Reason" value={cancelReason} onChange={event => setCancelReason(event.target.value)}>
                <option>Family cancelled</option>
                <option>Teacher unavailable</option>
                <option>Student illness</option>
                <option>Weather</option>
                <option>School closure</option>
                <option>Other</option>
              </Select>
              <Checkbox label="Credit a make-up to the family" checked={cancelCredit} onChange={event => setCancelCredit(event.target.checked)} />
              <Checkbox label="Still charge for this lesson" checked={cancelCharge} onChange={event => setCancelCharge(event.target.checked)} />
              <p style={{ margin: 0, color: colors.textSecondary, fontSize: typography.sizeSm }}>
                Recorded on the lesson: the reason, whether a make-up is owed, and whether the family is charged.
              </p>
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setCancelTarget(null)}>Keep lesson</Button>
            <Button variant="destructive" disabled={financialReview && externalIds.has(cancelTarget.id) && !requestedBy} onClick={cancelOccurrence}>Cancel lesson</Button>
          </ModalFooter>
        </Modal>
      )}
      {selected && !rescheduling && (
        <div ref={inspectorRef} role="dialog" aria-label="Booking details" tabIndex={-1} style={{ position: 'fixed', top: anchor.top, left: anchor.left, zIndex: 60, width: `min(${inspectorWidth}px, calc(100vw - 24px))`, boxSizing: 'border-box', maxHeight: `calc(100dvh - ${anchor.top + 12}px)`, background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: radius.lg, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', overflowY: 'auto', padding: spacing.lg }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs }}>
            <h2 style={{ flex: 1, minWidth: 0, margin: 0, overflowWrap: 'anywhere', fontSize: typography.sizeXl }}>{selected.title}</h2>
            {inspectorActions.length > 0 && <OverflowMenu key={selected.id} label="Booking actions" items={inspectorActions} />}
            <ControlButton kind="icon" aria-label="Close booking details" onClick={() => { setSelected(null); blockRef.current?.focus({ preventScroll: true }) }}><X size={18} aria-hidden="true" /></ControlButton>
          </div>
          <p style={{ margin: `0 0 ${spacing.md}`, color: colors.textSecondary, fontSize: typography.sizeBase }}>{dayName(selected.date)} · {inspectorTimeRange(selected.start, selected.end)}{selected.serviceType ? ` · ${serviceTypeLabel(selected.serviceType)}` : ''}</p>
          {(enrollmentKindLabel(selected) || selected.rescheduled) && <div style={{ display: 'flex', gap: spacing.xs, flexWrap: 'wrap', margin: `0 0 ${spacing.lg}` }}>
            {enrollmentKindLabel(selected) && <span style={inspectorChip}>{enrollmentKindLabel(selected)}</span>}
            {selected.rescheduled && <span style={inspectorChip}>Moved</span>}
          </div>}
          {isStaffDuty(selected.kind) && <p>{setup.locations.find(location => location.id === selected.locationId)?.values.name}{selected.notes ? ` · ${selected.notes}` : ''}</p>}
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.lg }}>
            {!isStaffDuty(selected.kind) && !(selected.kind === 'event' && externalIds.has(selected.id)) && <div>
              <dt style={inspectorLabel}>{selected.studentNames.length > 1 ? 'Students' : 'Student'}</dt>
              <dd style={{ ...inspectorValue, display: 'grid', justifyItems: 'start', gap: spacing.xs }}>
                {selected.studentNames.length ? selected.studentNames.map((name, index) => {
                  const studentId = selected.studentIds[index]
                  return studentId && studentOf(studentId) ? <ContactProfileLink key={studentId} name={name} onClick={() => { setStudentPanel(studentId); setSelected(null) }} /> : <span key={`${name}:${index}`}>{name}</span>
                }) : 'No student booked'}
              </dd>
            </div>}
            <div><dt style={inspectorLabel}>Teacher</dt><dd style={inspectorValue}>{selected.teacherName || 'Not assigned'}</dd></div>
            <div><dt style={inspectorLabel}>Room</dt><dd style={inspectorValue}>{selected.room || 'Not assigned'}</dd></div>
            <div><dt style={inspectorLabel}>Status</dt><dd style={{ ...inspectorValue, fontWeight: typography.weightNormal }}>{selected.status}{inspectedCancellation && ` · ${inspectedCancellation.reason}${inspectedCancellation.credited ? ' · make-up credited' : ''}${inspectedCancellation.charged ? ' · charged' : ' · not charged'}`}</dd></div>
            {review !== 'unbilled' && <div style={{ gridColumn: '1 / -1' }}><dt style={inspectorLabel}>Invoice</dt><dd style={inspectorValue}>{bookingReviewLabel(review)}</dd></div>}
          </dl>
          {inspectedAttendance.length > 0 && <section style={{ marginTop: spacing.lg, paddingTop: spacing.lg, borderTop: `1px solid ${colors.border}` }}>
            <h3 style={{ margin: `0 0 ${spacing.md}`, fontSize: typography.sizeMd }}>Take attendance</h3>
            <div style={{ display: 'grid', gap: spacing.md }}>
              {inspectedAttendance.map(({ lesson, name }) => <div key={lesson.id} role="group" aria-label={`Attendance · ${name}`}>
                {inspectedAttendance.length > 1 && <strong style={inspectorLabel}>{name}</strong>}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: spacing.xs }}>
                  {attendanceOutcomes.map(outcome => <ControlButton key={outcome} kind="toggle" selected={lesson.attendance === outcome} aria-pressed={lesson.attendance === outcome} style={{ border: `1px solid ${colors.border}`, borderRadius: radius.md, minHeight: 42, padding: spacing.xs, ...(lesson.attendance !== outcome && { color: colors.text }) }} onClick={() => onApply(current => markParticipantAttendance(expandPreviewCalendar(current, selected.date), lesson.id, lesson.attendance === outcome ? undefined : outcome))}>{outcome === 'Excused absence' ? 'Excused' : outcome}</ControlButton>)}
                </div>
              </div>)}
            </div>
          </section>}
        </div>
      )}


      {notice && !rescheduling && <div style={{ padding: '0 0 10px' }}><Notice variant="info" onDismiss={() => setNotice('')}>{notice}</Notice></div>}

      {message && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: spacing.md }} onClick={() => setMessage(null)}>
          <div style={{ width: 520, maxHeight: '85vh', overflowY: 'auto', background: colors.surface, borderRadius: radius.lg, padding: spacing.lg }} onClick={event => event.stopPropagation()}>
            <ContactBulkComposer tenantId="academy-calendar" contactIds={[message.contactId]} channel={message.channel} onClose={() => setMessage(null)} />
          </div>
        </div>
      )}

      {studentPanel && <StudentWorkspaceV3 initialData={data} initialMakeups={makeups} initialLocation={{ ...workspaceInitial, view: 'quick', section: 'profile', studentId: studentPanel, accountId: data.accounts.find(account => account.studentIds.includes(studentPanel))?.id || '' }} onClose={() => setStudentPanel(null)} renderContacts={() => null} onDemoChange={onDemoChange} />}

      {booking && <CalendarBookingModal onInvoice={onInvoiceBooking ? async (draft, invoice) => {
        let next
        try { next = saveCalendarBooking(bookingContext, draft) }
        catch (error) { return error instanceof Error ? error.message : 'Unable to save booking.' }
        if (!await onInvoiceBooking(next, invoice)) return 'Check Calendar and Billing before retrying.'
        closeBooking()
        return null
      } : undefined} initial={booking} blockOnly={!canCreateLessons} context={bookingContext} onClose={closeBooking} onStartLesson={onStartLesson} onChooseEvent={onChooseEvent} onSave={(draft, action = 'staff') => {
        try {
          if (draft.kind === 'lesson') { onEnroll(draft, action); setBooking(null); if (action === 'send') setNotice('Enrollment request sent · draft saved. Preview it in the family portal.'); return null }
          // Revalidate against the latest local snapshot inside the mutation as well.
          const withoutExisting = (current: FamilyPreviewData) => booking.existing ? { ...current, calendarBookings: current.calendarBookings?.filter(item => item.id !== booking.existing!.id) } : current
          saveCalendarBooking({ ...bookingContext, data: withoutExisting(bookingContext.data) }, draft)
          if (draft.kind === 'block') onSetup({ ...setup, resourceBlocks: [...(setup.resourceBlocks || []), { id: draft.id, values: { name: draft.title, booking: JSON.stringify(draft) } }] })
          else onApply(current => saveCalendarBooking({ ...bookingContext, data: withoutExisting(current) }, draft))
          closeBooking(); setNotice(draft.kind === 'block' ? 'Unavailable time saved.' : 'Booking added.')
          return null
        } catch (error) { return error instanceof Error ? error.message : 'Unable to save booking.' }
      }} />}
    </div></PageContainer>
  )
}

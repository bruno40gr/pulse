'use client'

import { useEffect, useMemo, useState } from 'react'
import type { FamilyPreviewData } from '@/beta-source/lib/academy-family-preview'
import type { AcademyGroup } from '@/beta-source/lib/academy-explorer'
import type { ExplorerEvent } from '@/beta-source/lib/event-explorer'
import type { SetupRecord } from '../content-studio-prototype/school-setup/setup-content'
import { betaAcademyTeachers } from '@/beta-source/lib/beta-academy-schedule'
import { betaCalendarOccurrences, betaShiftDate, betaWeekDates, betaWeekStart, type CalendarOccurrence } from '@/beta-source/lib/beta-academy-calendar'
import { expandPreviewCalendar } from '@/beta-source/lib/academy-makeup-preview'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { SurfacePanel } from '@/components/ui/SurfacePanel'
import { FieldLabel } from '@/components/ui/FieldLabel'
import { FieldValue } from '@/components/ui/FieldValue'
import { Button } from '@/components/ui/Button'
import { Notice } from '@/components/ui/Notice'
import { ControlButton } from '@/components/ui/ControlButton'
import { Select } from '@/components/ui/Select'
import { Input } from '@/components/ui/Input'
import { Textarea } from '@/components/ui/Textarea'
import { Tabs } from '@/components/ui/Tabs'
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/Modal'
import { LessonCard } from '../content-studio-prototype/students/LessonCard'
import { LessonStatus } from '../content-studio-prototype/students/LessonStatus'
import StudentWorkspaceV3 from '../content-studio-prototype/students/StudentWorkspaceV3'
import { workspaceInitial } from '@/beta-source/lib/academy-student-preview'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { NOTE_INK, noteBackground } from '@/lib/dashboard-note-appearance'
import { colors, radius, spacing, typography } from '@/lib/tokens'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import styles from './teacher-experience.module.css'

const teacherAttendanceOutcomes = ['Present', 'No-show'] as const
const longDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
/** Section heading date without a duplicated comma: "Wed Nov 4". */
const dayStamp = (date: string) => shortDate(date).replace(',', '')
function clockLabel(time: string) {
  const [hour, minute] = time.split(':').map(Number)
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''}${hour >= 12 ? 'pm' : 'am'}`
}
const timeRange = (start: string, end: string) => `${clockLabel(start)}–${clockLabel(end)}`
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
function parse<T>(value: string | undefined, fallback: T): T { try { return value ? JSON.parse(value) as T : fallback } catch { return fallback } }

/** One three-option attendance control for the schedule and the task queue. */
function AttendanceChoices({ label, value, onChange }: { label: string; value: string; onChange: (outcome: string) => void }) {
  return <div role="group" aria-label={label} style={{ display: 'flex', gap: spacing.xs, flexWrap: 'wrap' }}>{teacherAttendanceOutcomes.map(outcome => <ControlButton key={outcome} type="button" kind="tab" selected={value === outcome} aria-pressed={value === outcome} onClick={() => onChange(outcome)}>{outcome}</ControlButton>)}</div>
}

type LiveTeacherDay = {
  occurrences: CalendarOccurrence[]
  attendance: Record<string, string>
  notes: Record<string, { body: string; updated_at?: string }>
  messages: { id: string; occurrence_id: string; student_person_id: string; account_id: string; channel: 'sms' | 'email'; body: string; updated_at?: string }[]
  accounts: Record<string, { id: string; name: string; email: string | null; phone: string | null } | null>
  permissions: { attendance: boolean; notes: boolean; messages: boolean; studentContext: boolean; billing: boolean; subscriptions: boolean; scheduling: boolean; families: boolean; previewTeacher: boolean }
}

/** Sample teacher workspace. Edits are local until live teacher identity and storage exist. */
export default function TeacherExperience({ data, groups, events, setup, today, sample = false }: { data: FamilyPreviewData; groups: readonly AcademyGroup[]; events: readonly ExplorerEvent[]; setup: Record<string, SetupRecord[]>; today: string; onSetup?: (setup: Record<string, SetupRecord[]>) => void; sample?: boolean }) {
  const teachers = useMemo(() => betaAcademyTeachers(setup), [setup])
  const [teacherId, setTeacherId] = useState(teachers[0]?.id || '')
  const teacher = teachers.find(item => item.id === teacherId)
  const [canChooseTeacher, setCanChooseTeacher] = useState(sample)
  const [me, setMe] = useState<{ roleKey?: string; personId?: string; email?: string | null } | null>(null)
  const [liveDay, setLiveDay] = useState<LiveTeacherDay | null>(null)
  const [liveError, setLiveError] = useState('')
  const [studentPanel, setStudentPanel] = useState<string | null>(null)
  const [studentContext, setStudentContext] = useState<{ data: FamilyPreviewData; notes: Record<string, import('@/beta-source/lib/academy-student-preview').PreviewNote[]> } | null>(null)
  const [studentContextError, setStudentContextError] = useState('')
  useEffect(() => {
    if (sample) { setCanChooseTeacher(true); return }
    const controller = new AbortController()
    fetch('/api/account/me', { cache: 'no-store', signal: controller.signal })
      .then(async response => { if (!response.ok) return; const result = await response.json(); setMe(result); setCanChooseTeacher(result.roleKey === 'owner' || result.roleKey === 'admin') })
      .catch(() => {})
    return () => controller.abort()
  }, [sample])
  const liveTeacherPersonId = teacher?.values.personId || teacher?.id || me?.personId || ''
  useEffect(() => {
    if (sample || !liveTeacherPersonId) return
    const controller = new AbortController()
    setLiveError('')
    fetch(`/api/academy/teacher-day?teacher=${encodeURIComponent(liveTeacherPersonId)}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const result = await response.json().catch(() => null)
        if (!response.ok) throw new Error(result?.error || 'The teaching day could not be loaded.')
        setLiveDay(result)
      })
      .catch(cause => { if (!controller.signal.aborted) setLiveError(cause instanceof Error ? cause.message : 'The teaching day could not be loaded.') })
    return () => controller.abort()
  }, [sample, liveTeacherPersonId])
  useEffect(() => {
    if (!studentPanel) return
    const controller = new AbortController()
    setStudentContext(null); setStudentContextError('')
    fetch(`/api/academy/teacher-day/student?student_person_id=${encodeURIComponent(studentPanel)}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => { const result = await response.json().catch(() => null); if (!response.ok || !result?.data) throw new Error(result?.error || 'The student context could not be loaded.'); setStudentContext(result) })
      .catch(cause => { if (!controller.signal.aborted) setStudentContextError(cause instanceof Error ? cause.message : 'The student context could not be loaded.') })
    return () => controller.abort()
  }, [studentPanel])
  // A teacher account signs in as one staff record; owners can still switch the preview.
  // Records created before person linking fall back to the staff email, which is unique per person.
  const meEmail = (me?.email || '').trim().toLowerCase()
  const ownTeacher = teachers.find(item =>
    (me?.personId && (item.values.personId === me.personId || item.id === me.personId)) || (meEmail && (item.values.email || '').trim().toLowerCase() === meEmail))
  const unlinkedTeacher = Boolean(me) && !canChooseTeacher && !ownTeacher
  useEffect(() => {
    // The owner's first view is their own teaching day, not the first teacher in the catalogue.
    if (!ownTeacher) return
    setTeacherId(current => (!current || current === teachers[0]?.id ? ownTeacher.id : current))
  }, [ownTeacher, teachers])
  const [range, setRange] = useState<'Day' | 'Week'>('Day')
  const [date, setDate] = useState(today)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60000); return () => window.clearInterval(timer) }, [])
  const [attendance, setAttendance] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [savedNotes, setSavedNotes] = useState<Record<string, string>>({})
  const [lessonAction, setLessonAction] = useState<{ sessionId: string; kind: 'notes'; participantId?: string } | null>(null)
  const [notice, setNotice] = useState('')
  const live = !sample ? liveDay : null
  const schoolTimezone = setup.school?.[0]?.values?.timezone || 'America/Los_Angeles'
  const nowParts = new Intl.DateTimeFormat('en-US', { timeZone: schoolTimezone, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(now))
  const nowMinutes = Number(nowParts.find(part => part.type === 'hour')?.value || 0) * 60 + Number(nowParts.find(part => part.type === 'minute')?.value || 0)
  useEffect(() => {
    if (!liveDay) return
    setAttendance(liveDay.attendance)
    setSavedNotes(Object.fromEntries(Object.entries(liveDay.notes).map(([id, note]) => [id, note.body])))
    setNotes(Object.fromEntries(Object.entries(liveDay.notes).map(([id, note]) => [id, note.body])))
  }, [liveDay, teacherId])
  const dates = useMemo(() => range === 'Day' ? [date] : betaWeekDates(betaWeekStart(date)), [date, range])
  const expanded = useMemo(() => expandPreviewCalendar(data, dates[dates.length - 1]), [data, dates])
  const sessions = (live
    ? live.occurrences
    : betaCalendarOccurrences(expanded, groups, events, dates)
      .filter(item => item.teacherIds?.includes(teacherId) || item.teacherId === teacherId || item.teacherName === teacher?.name))
    .filter(item => dates.includes(item.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
  type TeacherParticipant = {
    id: string
    session: CalendarOccurrence
    lesson?: { id: string; attendance?: string }
    student: { id: string; firstName: string; lastName: string; enrollments: { program?: string }[] }
  }
  const participants: TeacherParticipant[] = live
    ? sessions.flatMap(session => session.studentIds.map((studentId, index) => {
      const parts = (session.studentNames[index] || 'Student').trim().split(/\s+/)
      return { id: `${session.id}:${studentId}`, session, student: { id: studentId, firstName: parts[0] || 'Student', lastName: parts.slice(1).join(' '), enrollments: [] } }
    }))
    : sessions.flatMap(session => (session.participantLessonIds || []).flatMap(id => {
      const lesson = expanded.lessons.find(item => item.id === id)
      const student = expanded.students.find(item => item.enrollments.some(enrollment => enrollment.id === lesson?.enrollmentId))
      return lesson && student ? [{ id, lesson, student, session }] : []
    }))
  const actionable = participants.filter(item => item.session.status !== 'Cancelled')
  const attendanceDone = (item: TeacherParticipant) => Boolean(attendance[item.id] || item.lesson?.attendance)
  const notesDone = (item: TeacherParticipant) => Boolean(savedNotes[item.id])
  const pendingAttendance = actionable.filter(item => !attendanceDone(item))
  const pendingNotes = actionable.filter(item => !notesDone(item))
  const studentIds = new Set(sessions.filter(item => item.status !== 'Cancelled').flatMap(item => item.studentIds))
  const students = live
    ? [...new Map(sessions.flatMap(session => session.studentIds.map((id, index) => {
      const parts = (session.studentNames[index] || 'Student').trim().split(/\s+/)
      return [id, { id, firstName: parts[0] || 'Student', lastName: parts.slice(1).join(' '), enrollments: [] as { program?: string }[] }] as const
    }))).values()].filter(student => studentIds.has(student.id))
    : expanded.students.filter(student => studentIds.has(student.id))
  const mentioned = useMemo(() => live ? [] : teacher ? expanded.students.flatMap(student => student.notes.filter(note => note.mentions?.includes(teacher.name) || note.text.includes(`@${teacher.name}`)).map(note => ({ note, student }))) : [], [expanded.students, teacher, live])
  const activeSession = sessions.find(session => session.id === lessonAction?.sessionId)
  const activeParticipants = participants.filter(item => item.session.id === activeSession?.id && (!lessonAction?.participantId || item.id === lessonAction.participantId))
  function openAction(sessionId: string, participantId?: string) {
    setLessonAction({ sessionId, kind: 'notes', participantId })
  }
  async function saveAttendance(owners: TeacherParticipant[], outcome: string) {
    setAttendance(current => { const next = { ...current }; owners.forEach(item => { next[item.id] = outcome }); return next })
    if (!live) return
    setNotice('Saving attendance…')
    const results = await Promise.all(owners.map(item => fetch('/api/academy/teacher-day', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'attendance', occurrence_id: item.session.id, student_person_id: item.student.id, status: outcome }),
    })))
    const failed = results.find(response => !response.ok)
    setNotice(failed ? 'Attendance was not saved. Try again.' : 'Attendance saved.')
  }
  async function saveLessonNote(item: TeacherParticipant) {
    const body = (notes[item.id] || '').trim()
    if (!body) return
    if (!live) {
      setSavedNotes(current => ({ ...current, [item.id]: body }))
      setNotice('Lesson note saved in this sample only.')
      return
    }
    if (!live.permissions.notes) { setNotice('You do not have permission to save lesson notes.'); return }
    setNotice('Saving lesson note…')
    const response = await fetch('/api/academy/teacher-day', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'note', occurrence_id: item.session.id, student_person_id: item.student.id, body }),
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) { setNotice(result?.error || 'The lesson note could not be saved.'); return }
    setSavedNotes(current => ({ ...current, [item.id]: body }))
    setNotice('Lesson note saved.')
  }
  async function saveStudentNote(studentId: string, kind: 'notes' | 'internal', note: { text: string }) {
    if (!live) return
    // The workspace uses the student record id; contact notes are stored on the person record.
    const personId = studentContext?.data.students[0]?.id === studentId ? studentPanel : studentId
    const path = kind === 'internal' ? 'internal-notes' : 'student-notes'
    const response = await fetch(`/api/contacts/${encodeURIComponent(personId || studentId)}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: note.text }) })
    if (!response.ok) setNotice('The student note could not be saved.')
  }
  const studentControl = (id: string, name: string) => live?.permissions.studentContext
    ? <ControlButton kind="name" type="button" onClick={() => setStudentPanel(id)}>{name}<ArrowUpRight size={13} aria-hidden="true" /></ControlButton>
    : <span>{name}</span>
  const summary = [{ label: 'Sessions', value: sessions.filter(item => item.status !== 'Cancelled').length }, { label: 'Students', value: students.length }, { label: 'Attendance to mark', value: pendingAttendance.length }, { label: 'Lesson notes to add', value: pendingNotes.length }]

  function sessionCard(session: CalendarOccurrence) {
    const cancelled = session.status === 'Cancelled'
    const rescheduled = Boolean(session.originalDate && session.originalDate !== session.date)
    const owners = participants.filter(item => item.session.id === session.id)
    const group = owners.length > 1
    const badge = cancelled ? 'Cancelled' : rescheduled ? 'Rescheduled' : session.status
    const start = minutesOf(session.start), end = minutesOf(session.end)
    const inProgress = !sample && !cancelled && session.date === today && nowMinutes >= start && nowMinutes < end
    const afterClass = !sample && !cancelled && (session.date < today || (session.date === today && nowMinutes >= end))
    const needsAttendance = (item: TeacherParticipant) => afterClass && !attendanceDone(item)
    const noteControl = (item: TeacherParticipant) => <ControlButton kind="link" type="button" onClick={() => openAction(session.id, item.id)}>{savedNotes[item.id] ? 'Edit note' : 'Add note'}</ControlButton>
    const attendanceControl = (item: TeacherParticipant) => <AttendanceChoices label={`Attendance for ${item.student.firstName} ${item.student.lastName}`} value={attendance[item.id] || item.lesson?.attendance || ''} onChange={outcome => void saveAttendance([item], outcome)} />
    const privateOwner = owners.length === 1 ? owners[0] : null
    const studentRows = !cancelled && group ? <div className={styles.list}>{owners.map(item => <div key={item.id} className={styles.roster} style={{ display: 'flex', flexDirection: 'column', gap: spacing.xs }}><div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' }}>{studentControl(item.student.id, `${item.student.firstName} ${item.student.lastName}`)}<div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>{needsAttendance(item) && <LessonStatus status="Attendance needed" />}{attendanceControl(item)}</div></div><div>{noteControl(item)}</div></div>)}</div> : !cancelled && privateOwner ? <div>{noteControl(privateOwner)}</div> : undefined
    return <LessonCard key={`${session.id}:${session.date}`} cancelled={cancelled}
      title={timeRange(session.start, session.end)}
      subtitle={`${session.title} · ${session.room || 'Room unassigned'}`}
      metadata={<><span style={{ ...typography.body, color: colors.text }}>{session.studentIds.length ? session.studentIds.map((id, index) => <span key={id}>{index ? ', ' : ''}{studentControl(id, session.studentNames[index] || 'Student')}</span>) : 'No students assigned'}</span>{inProgress && <LessonStatus status="In progress" />}{!inProgress && privateOwner && needsAttendance(privateOwner) && <LessonStatus status="Attendance needed" />}{badge !== 'Scheduled' && badge !== 'Booked' && !inProgress && <LessonStatus status={badge} />}</>}
      actions={!cancelled && privateOwner ? attendanceControl(privateOwner) : undefined}
      details={studentRows} />
  }

  // A staff account with no teaching record must never see another teacher's day.
  if (unlinkedTeacher) return <PageContainer>
    <div data-teacher-experience className={styles.workspace}>
      <PageHeader title="My teaching day" subtitle="Your schedule, students and follow-through in one place." />
      <Notice>This login is not connected to a teaching profile yet. Ask the school office to link your account to your staff record.</Notice>
    </div>
  </PageContainer>

  if (!sample && !liveDay && !liveError) return <PageContainer><LoadingSkeleton label="Loading teaching day" /></PageContainer>

  return <PageContainer>
    <div data-teacher-experience className={styles.workspace} style={{ '--teacher-border': colors.border, '--teacher-muted': colors.textSecondary } as React.CSSProperties}>
      <PageHeader title="My teaching day" subtitle="Your schedule, students and follow-through in one place." />
      {liveError && <Notice variant="error">{liveError}</Notice>}
      {studentContextError && <Notice variant="error">{studentContextError}</Notice>}
      {sample && <p className={styles.muted} role="note">Sample school · these are fictional teachers and students, not a real school.</p>}
      <div className={styles.controls}>
        {canChooseTeacher && <Select label="Preview teacher" value={teacherId} onChange={event => { setTeacherId(event.target.value); setLiveDay(null); setLiveError(''); setLessonAction(null); setNotice('') }}>{teachers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select>}
        <Tabs ariaLabel="Teaching range" variant="prominent" activeKey={range} onChange={setRange} items={[{ key: 'Day', label: 'Day' }, { key: 'Week', label: 'Week' }]} />
        {range === 'Day' ? <div className={styles.dateControls}>
          <Button variant="secondary" onClick={() => setDate(today)}>Today</Button>
          <div style={{ width: 158 }}><Input type="date" aria-label="Teaching date" value={date} onChange={event => { if (event.target.value) setDate(event.target.value) }} /></div>
        </div> : <div className={styles.dateControls}>
          <ControlButton kind="icon" aria-label="Previous week" onClick={() => setDate(betaShiftDate(date, -7))}><ChevronLeft size={18} /></ControlButton>
          <Button variant="secondary" onClick={() => setDate(today)}>This week</Button>
          <strong>{`Week of ${shortDate(betaWeekStart(date))}`}</strong>
          <ControlButton kind="icon" aria-label="Next week" onClick={() => setDate(betaShiftDate(date, 7))}><ChevronRight size={18} /></ControlButton>
        </div>}
      </div>
      <div aria-label="Teaching summary" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: spacing.md }}>{summary.map(item => <SurfacePanel key={item.label} appearance="flat" padding={spacing.lg}><FieldLabel>{item.label}</FieldLabel><FieldValue style={typography.h1}>{item.value}</FieldValue></SurfacePanel>)}</div>
      {notice && <p role="status" className={styles.muted}>{notice}</p>}
      <div className={styles.list}>
        {range === 'Day' ? <section>
          <SectionTitle as="h2">{date === today ? `Today, ${dayStamp(date)}` : longDate(date)}</SectionTitle>
          {!sessions.length && <p className={styles.muted}>No sessions in this period.</p>}
          <div className={styles.list}>{sessions.map(sessionCard)}</div>
        </section> : dates.filter(day => sessions.some(session => session.date === day)).map(day => <section key={day}>
          <SectionTitle as="h2">{day === today ? `Today, ${dayStamp(day)}` : longDate(day)}</SectionTitle>
          <div className={styles.list}>{sessions.filter(session => session.date === day).map(sessionCard)}</div>
        </section>)}
        {teacher && <TeacherAvailabilityBlocks values={teacher.values} />}
        {mentioned.length > 0 && <DenseSectionPanel title="Sticky notes mentioning you">
          <div className={styles.list}>{mentioned.map(({ note, student }) => <div key={note.id} style={{ background: noteBackground('yellow', Boolean(note.completed_at)), color: NOTE_INK, borderRadius: radius.md, padding: spacing.md }}><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{note.text}</p><span className={styles.muted}>{student.firstName} {student.lastName} · {note.actor_name}</span></div>)}</div>
        </DenseSectionPanel>}
      </div>
      {studentPanel && studentContext && <StudentWorkspaceV3
        teacherContext
        initialData={studentContext.data}
        initialNotes={studentContext.notes}
        initialLocation={{ ...workspaceInitial, view: 'quick', section: 'profile', studentId: studentContext.data.students[0]?.id || '', accountId: studentContext.data.accounts[0]?.id || '' }}
        onAddTeacherNote={saveStudentNote}
        onClose={() => setStudentPanel(null)}
      />}
      {studentPanel && !studentContext && !studentContextError && <LoadingSkeleton label="Loading student context" />}
      <Modal isOpen={Boolean(activeSession && lessonAction)} onClose={() => setLessonAction(null)} ariaLabel="Leave notes">
        <ModalHeader title="Leave notes" onClose={() => setLessonAction(null)} />
        <ModalBody><div className={styles.list}>
          {activeSession && <p className={styles.muted}>{shortDate(activeSession.date)} · {timeRange(activeSession.start, activeSession.end)} · {activeSession.title}</p>}
          {lessonAction?.kind === 'notes' && activeParticipants.map(item => <div key={item.id} className={styles.list}><Textarea label={`Lesson note for ${item.student.firstName} ${item.student.lastName}`} value={notes[item.id] || ''} onChange={event => setNotes(current => ({ ...current, [item.id]: event.target.value }))} /><Button disabled={!notes[item.id]?.trim() || Boolean(live && !live.permissions.notes)} onClick={() => void saveLessonNote(item)}>Save note</Button>{savedNotes[item.id] && <p role="status">Saved · not published</p>}</div>)}
        </div></ModalBody>
        <ModalFooter><Button onClick={() => setLessonAction(null)}>Done</Button></ModalFooter>
      </Modal>
    </div>
  </PageContainer>
}


const availabilityDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
function clockFromMinutes(value: number) { return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}` }

/** Read-only availability blocks; editing stays with the school office. */
function TeacherAvailabilityBlocks({ values }: { values: Record<string, string> }) {
  const blocks = parse<{ day: number; from: number; to: number }[]>(values.availability, [])
  const fallback = availabilityDays.flatMap((day, index) => values.days?.includes(day)
    ? [{ day: index, from: Number(values.from?.slice(0, 2) || 9) * 60 + Number(values.from?.slice(3) || 0), to: Number(values.to?.slice(0, 2) || 18) * 60 + Number(values.to?.slice(3) || 0) }]
    : [])
  const visible = blocks.length ? blocks : fallback
  const timeOff = parse<{ start: string; end: string; allDay?: boolean }[]>(values.timeOff, [])
  return <DenseSectionPanel title="Availability" headingLevel="h2">
    <div className={styles.list}>
      {availabilityDays.map((day, index) => <div key={day} style={{ display: 'grid', gridTemplateColumns: '90px minmax(0, 1fr)', gap: spacing.sm, alignItems: 'start' }}>
        <span className={styles.muted}>{day}</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.xs }}>
          {visible.filter(block => block.day === index).map((block, blockIndex) => <span key={`${day}:${blockIndex}`} style={{ background: colors.surfaceMuted, border: `1px solid ${colors.border}`, borderRadius: radius.sm, padding: `${spacing.xs} ${spacing.sm}`, fontSize: typography.sizeSm }}>{timeRange(clockFromMinutes(block.from), clockFromMinutes(block.to))}</span>)}
          {!visible.some(block => block.day === index) && <span className={styles.muted}>Unavailable</span>}
        </div>
      </div>)}
      {timeOff.length > 0 && <p className={styles.muted}>Time off: {timeOff.map(item => `${item.start}${item.end !== item.start ? `–${item.end}` : ''}${item.allDay ? ' · all day' : ''}`).join(', ')}</p>}
    </div>
  </DenseSectionPanel>
}

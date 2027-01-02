'use client'

import { useMemo, useRef, useState, useEffect } from 'react'
import { MakeupWeek } from '@/components/academy/PrivateMakeups'
import { FamilyRescheduleCards } from '@/components/ui/FamilyRescheduleCards'
import { Badge, Button, DenseSectionPanel, DetailField, FieldGrid, Notice, Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/academy/ui'
import { SectionHeader, SectionHeading } from './SectionHeader'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import { previewStudentName } from '@/lib/academy/academy-student-preview'
import { formatFeeCents, lessonChangeStatusBadge, lessonChangeStatusLabel, type LessonChangePreview, type LessonChangeRequestRecord } from '@/lib/academy/parent-lesson-changes'
import { parentLessonTimes, reviewParentChange, submitParentChange, type ParentLesson, type ParentLessonChanges } from '@/lib/academy/parent-lesson-client'
import { spacing } from '@/lib/tokens'

type Drafts = Record<string, { date: string; time: string; teacher: string }>
type Reviewed = { lesson: ParentLesson; quote: LessonChangePreview; token: string }
type Outcome = { item: Reviewed; saved?: LessonChangeRequestRecord; error?: string }
const when = (start: string) => formatScheduleDate(start.slice(0, 10)) + ' · ' + formatScheduleTime(start.slice(11, 16))
const wall = (draft: Drafts[string]) => draft.date + 'T' + draft.time
const start = (lesson: ParentLesson) => lesson.date + 'T' + lesson.time
const overlaps = (a: string, aMinutes: number, b: string, bMinutes: number) => {
  const left = Date.parse(a + ':00Z'), right = Date.parse(b + ':00Z')
  return left < right + bMinutes * 60000 && right < left + aMinutes * 60000
}

/** Beta's coordinated planner, backed by individual verified occurrence reviews.
 * Each submitted request is idempotent. Do not claim an atomic batch. */
export function ParentBulkLessonChanges({ mode, items, lessons, changes, onBack, onDone, onBusy }: {
  mode: 'move' | 'cancel'; items: ParentLesson[]; lessons: ParentLesson[]; changes: ParentLessonChanges
  onBack: () => void; onDone: () => void; onBusy: (busy: boolean) => void
}) {
  const [activeId, setActiveId] = useState(items[0]?.id)
  const [drafts, setDrafts] = useState<Drafts>({})
  const [reviewed, setReviewed] = useState<Reviewed[]>([])
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const active = items.find(item => item.id === activeId)
  const move = mode === 'move'
  const planned = items.filter(lesson => !move || drafts[lesson.id])
  const source = useMemo(() => active ? ({
    lessons: lessons.filter(item => item.id !== active.id && item.timezone === active.timezone).map(item => ({
      id: item.id, studentId: item.studentId, name: previewStudentName(item.student), subject: item.program,
      start: drafts[item.id] ? wall(drafts[item.id]) : start(item), minutes: item.duration, makeup: item.makeup,
    })),
    times: async (from: string, signal: AbortSignal) => {
      const slots = await parentLessonTimes(changes, active, from, signal)
      return slots.filter(slot => !items.some(other => other.id !== active.id && drafts[other.id] &&
        other.timezone === active.timezone && (other.studentId === active.studentId || other.teacher === active.teacher) &&
        overlaps(slot, active.duration, wall(drafts[other.id]), other.duration)))
    },
  }) : undefined, [active, changes, drafts, items, lessons])
  function clear(id: string) { setDrafts(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id))); setError('') }
  function choose(value: string) {
    if (!active) return
    if (value === start(active)) { clear(active.id); return }
    setDrafts(current => ({ ...current, [active.id]: { date: value.slice(0, 10), time: value.slice(11, 16), teacher: active.teacher } }))
    setError('')
  }
  function back() {
    if (busy) return
    if (outcomes) { onDone(); return }
    onBack()
  }
  async function prepare() {
    if (locked.current || !planned.length) return
    locked.current = true; setBusy(true); onBusy(true); setError('')
    try {
      const next: Reviewed[] = []
      for (const lesson of planned) {
        if (!alive.current) return
        if (move ? !lesson.options?.move : !lesson.options?.cancel) throw Error('One of the selected lessons is no longer eligible. Return to Lessons and choose again.')
        const quote = await reviewParentChange(changes, lesson, mode, move ? wall(drafts[lesson.id]) : null)
        next.push({ lesson, quote, token: crypto.randomUUID() })
      }
      if (alive.current) setReviewed(next)
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : 'Could not review the selected lessons.')
    } finally { locked.current = false; if (alive.current) { setBusy(false); onBusy(false) } }
  }
  async function confirm() {
    if (locked.current || !reviewed.length || outcomes) return
    locked.current = true; setBusy(true); onBusy(true); setError('')
    const results: Outcome[] = []
    try {
      for (const item of reviewed) {
        if (!alive.current) break
        try {
          const saved = await submitParentChange(changes, item.lesson, item.quote, item.token)
          results.push({ item, saved })
        } catch (cause) {
          results.push({ item, error: cause instanceof Error ? cause.message : 'Could not verify this change.' })
        }
      }
      if (alive.current) setOutcomes(results)
      changes.refresh()
    } finally { locked.current = false; if (alive.current) { setBusy(false); onBusy(false) } }
  }
  const details = (item: Reviewed) => <DenseSectionPanel key={item.lesson.id} title={previewStudentName(item.lesson.student) + ' · ' + item.lesson.program}
    actions={<Badge variant={item.quote.executionMode === 'immediate' ? 'success' : 'warning'}>{item.quote.executionMode === 'immediate' ? 'Immediate' : 'Staff approval'}</Badge>}>
    <FieldGrid><DetailField label="Original lesson" value={when(item.quote.originalStart)} />
      {item.quote.proposedStart && <DetailField label="New time" value={when(item.quote.proposedStart)} />}
      <DetailField label="Fee" value={formatFeeCents(item.quote.feeCents)} /><DetailField label="Makeup credits" value={item.quote.creditEffect} /></FieldGrid>
    <p>{item.quote.policySummary}</p>{item.quote.uncertainty && <Notice variant="warning">{item.quote.uncertainty}</Notice>}
  </DenseSectionPanel>
  const results = outcomes && <div style={{ display: 'grid', gap: spacing.md }}>
    {outcomes.map(({ item, saved, error }) => <DenseSectionPanel key={item.lesson.id} title={previewStudentName(item.lesson.student) + ' · ' + item.lesson.program}
      actions={saved ? <Badge variant={lessonChangeStatusBadge(saved.status)}>{lessonChangeStatusLabel(saved.status)}</Badge> : <Badge variant="error">Not verified</Badge>}>
      <p>{saved ? saved.outcomeSummary : error}</p>
      {saved && <DetailField label="Reference" value={saved.referenceCode} />}
    </DenseSectionPanel>)}
    {outcomes.some(item => !item.saved) && <Notice variant="warning">Check the refreshed lesson list and requests before trying again. Successfully submitted changes are not rolled back.</Notice>}
  </div>
  const reviewBody = <div style={{ display: 'grid', gap: spacing.md }}>
    {results || (reviewed.length ? <>{reviewed.map(details)}<Notice variant="info">Changes are confirmed separately for each lesson. If availability changes, some may not go through.</Notice></> :
      <>{!move && items.map(lesson => <DenseSectionPanel key={lesson.id} title={previewStudentName(lesson.student) + ' · ' + lesson.program}>{when(start(lesson))} · {lesson.teacher}</DenseSectionPanel>)}</>)}
    {error && <Notice variant="error">{error}</Notice>}
  </div>
  const actions = outcomes ? <Button onClick={onDone}>Back to lessons</Button> : reviewed.length ? <>
    <Button variant="secondary" disabled={busy} onClick={() => { setReviewed([]); setError('') }}>Edit choice</Button>
    <Button variant={move ? 'primary' : 'destructive'} disabled={busy} onClick={() => void confirm()}>{busy ? 'Confirming…' : move ? 'Confirm ' + reviewed.length + (reviewed.length === 1 ? ' change' : ' changes') : 'Cancel ' + reviewed.length + ' lessons'}</Button>
  </> : <><Button variant="secondary" disabled={busy} onClick={back}>{move ? 'Back to lessons' : 'Keep lessons'}</Button>
    <Button disabled={busy || !planned.length} onClick={() => void prepare()}>{busy ? 'Checking policy…' : move ? 'Review ' + planned.length + (planned.length === 1 ? ' change' : ' changes') : 'Review cancellations'}</Button></>
  if (!move) return <Modal isOpen onClose={back} size="md" layout="content" ariaLabel="Cancel selected lessons">
    <ModalHeader title={outcomes ? 'Cancellation results' : `Cancel ${items.length} lessons?`} onClose={back} />
    <ModalBody>{reviewBody}</ModalBody><ModalFooter>{actions}</ModalFooter>
  </Modal>
  if (!active) return null
  if (reviewed.length || outcomes) return <div style={{ display: 'grid', gap: spacing.md }}>
    <SectionHeader onBack={back} backLabel="Back to lessons"><SectionHeading>{outcomes ? 'Lesson change results' : 'Review lesson changes'}</SectionHeading></SectionHeader>
    {reviewBody}<div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.sm }}>{actions}</div>
  </div>
  const controls = <><FamilyRescheduleCards items={items} activeId={activeId} moves={drafts} onFocus={item => { setActiveId(item.id); setError('') }} onClear={clear} />
    {error && <Notice variant="error">{error}</Notice>}{actions}</>
  return <div style={{ display: 'grid', gap: spacing.md }}>
    <SectionHeader onBack={back} backLabel="Back to lessons"><SectionHeading>Reschedule together</SectionHeading></SectionHeader>
    <MakeupWeek key={active.id} reschedule={source} todayOverride={changes.todayOverride} tenant={changes.tenant} view="parent" busy={busy} selected={drafts[active.id] ? wall(drafts[active.id]) : ''}
      item={{ credit: active.occurrenceId, studentId: active.studentId, student: previewStudentName(active.student), subject: active.program, minutes: active.duration, missed: start(active), timezone: active.timezone, location: '', expires: null, booking: null, scheduled: null }}
      onChoose={choose} onReset={() => clear(active.id)}>{controls}</MakeupWeek>
  </div>
}

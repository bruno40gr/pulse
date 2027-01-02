'use client'

import { useRescheduleAvailability } from '@/components/academy/odeon-demo/CalendarEnrollmentContext'

import { useState } from 'react'
import { weekStart } from '@/lib/academy/academy-enrollment-schedule'
import type { MakeupPreviewState } from '@/lib/academy/academy-makeup-preview'
import type { FamilyPreviewData } from '@/lib/academy/academy-family-preview'
import { projectFamilyMoves, type FamilyMoves } from '@/lib/academy/family-reschedule'
import { MoveLesson } from './MoveLesson'
import { spacing } from '@/lib/academy/tokens'
import { ConfirmActionButton } from './ConfirmActionButton'
import type { ScheduledClassItem } from './ScheduledClass'
import { FamilyRescheduleCards } from '@/components/ui/FamilyRescheduleCards'
export { FamilyRescheduleCards } from '@/components/ui/FamilyRescheduleCards'
import { familyBookingReferences } from '@/lib/academy/family-booking-calendar'

export function FamilyReschedule({ items, data, state, accountName, week, onWeek, onBack, onConfirm }: {
  items: ScheduledClassItem[]; data: FamilyPreviewData; state: MakeupPreviewState; accountName: string; week: string
  onWeek: (week: string) => void; onBack: () => void; onConfirm: (moves: FamilyMoves) => string | null
}) {
  const resolveSlots = useRescheduleAvailability()
  const [activeId, setActiveId] = useState(items[0]?.id)
  const [focusVersion, setFocusVersion] = useState(0)
  const [moves, setMoves] = useState<FamilyMoves>({})
  const [error, setError] = useState('')
  const active = items.find(item => item.id === activeId)
  if (!active) return null
  const count = Object.keys(moves).length
  const otherMoves = Object.fromEntries(Object.entries(moves).filter(([id]) => id !== activeId))
  const availability = projectFamilyMoves(data, state, otherMoves)
  const references = familyBookingReferences(data, state, active.student.id, active.id)
  const proposals = familyBookingReferences(availability.data, availability.state, active.student.id)
    .filter(item => Object.hasOwn(otherMoves, item.id.slice('family:'.length)))
    .map(item => ({ ...item, id: `proposed:${item.id}`, proposed: true }))
  const slotData = { ...availability.data, lessons: availability.data.lessons.filter(item => item.id !== activeId) }
  const slotState = { ...availability.state, items: availability.state.items.filter(item => item.id !== activeId) }
  function focusLesson(item: ScheduledClassItem) { setActiveId(item.id); setFocusVersion(value => value + 1); onWeek(weekStart(moves[item.id]?.date || item.date)) }
  function back() { if (!count || window.confirm('Discard the proposed lesson changes?')) onBack() }
  function undo(id: string) { setMoves(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id))); setError('') }
  return <section aria-label="Reschedule together" style={{ display: 'grid', gap: 16, minWidth: 0 }}>
    <MoveLesson referenceLessons={[...references, ...proposals]} key={`${activeId}:${focusVersion}`} item={active} data={availability.data} state={availability.state} accountName={accountName} initialDate={week} onWeek={onWeek} onBack={back} rightControls={<div style={{ display: 'grid', gap: spacing.md }}>    <FamilyRescheduleCards items={items} activeId={activeId} moves={moves} onFocus={focusLesson} onClear={undo} />
    <ConfirmActionButton disabled={!count} loadingLabel="Rescheduling lessons" onClick={() => setError(onConfirm(moves) || '')}>Confirm {count} {count === 1 ? 'change' : 'changes'}</ConfirmActionButton>
{error && <p role="alert">{error}</p>}</div>} draftBooking={moves[activeId] || null} onDraftChange={booking => {
      if (!booking || (booking.date === active.date && booking.time === active.time && booking.teacher === active.teacher)) { undo(activeId); return }
      setMoves(current => ({ ...current, [activeId]: booking })); setError('')
    }} availableSlots={date => resolveSlots(slotData, slotState, { id: active.id, lessonId: active.id, studentId: active.student.id, enrollmentId: active.enrollmentId, date: active.date, duration: active.duration, program: active.program, teacher: active.teacher, service: active.enrollment.service }, date, active.program, false)} onMove={() => null} />
  </section>
}


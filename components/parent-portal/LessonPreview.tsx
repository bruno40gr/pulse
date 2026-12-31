'use client'

import { ConfirmActionButton } from '@/components/ui/ConfirmActionButton'

import { useState } from 'react'
import { Button, DenseSectionPanel, DetailField, FieldGrid, Select } from '@/components/academy/ui'
import type { AbsenceRecord } from '@/lib/academy/academy-makeup-preview'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import { spacing, typography } from '@/lib/academy/tokens'
import { SectionHeader, SectionHeading } from './SectionHeader'
import type { workspaceOccurrences } from '@/lib/academy/academy-student-preview'
type WorkspaceOccurrence = ReturnType<typeof workspaceOccurrences>[number]

export function LessonPreview({ backLabel, eligible, policy, readOnly, lesson, parent, absence, onCancel, onSchedule, onBack }: { backLabel?: string; onBack: () => void; eligible: boolean; policy?: boolean; readOnly?: boolean; lesson: Pick<WorkspaceOccurrence, 'date' | 'time' | 'teacher' | 'room' | 'status'> & { enrollment: { duration: number } }; parent: boolean; absence?: AbsenceRecord; onCancel: (grantLate: boolean) => string | null | Promise<string | null>; onSchedule: (id: string) => void }) {
  const [grantLate, setGrantLate] = useState(false)
  const [error, setError] = useState('')

  const makeupId = absence?.makeupId
  return <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.lg }}>
    <SectionHeader onBack={onBack} backLabel={backLabel || "Back to lessons"}><SectionHeading>{readOnly ? 'Lesson' : 'Cancel lesson'}</SectionHeading></SectionHeader>
    <DenseSectionPanel title="Lesson" actions={!readOnly && !absence && lesson.status === 'Scheduled' ? <ConfirmActionButton variant="destructive" onClick={async () => setError(await onCancel(grantLate) || '')}>Cancel lesson</ConfirmActionButton> : undefined}>
      {!readOnly && !absence && <p style={{ ...typography.body, marginTop: 0 }}>{eligible || grantLate ? 'Cancelling returns a makeup credit.' : policy ? 'Cancelling this lesson will not issue a makeup credit.' : 'Cancelling this lesson will forfeit the makeup credit because it is less than 24 hours away.'}</p>}
      <FieldGrid>
      <DetailField label="Date" value={formatScheduleDate(lesson.date, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })} />
      <DetailField label="Time" value={`${formatScheduleTime(lesson.time)} · ${lesson.enrollment.duration} min`} />
      <DetailField label="Teacher for this lesson" value={lesson.teacher} /><DetailField label="Room" value={lesson.room} />
      <DetailField label="Status" value={lesson.status} />{!readOnly && <DetailField label="Makeup" value={absence ? absence.makeupId ? 'Added' : 'Not granted' : eligible || grantLate ? 'Eligible' : policy ? 'Not eligible' : 'Under 24 hours'} />}
    </FieldGrid>{!parent && !eligible && !absence && <div style={{ marginTop: spacing.lg }}><Select label="Makeup exception" value={grantLate ? 'grant' : 'none'} onChange={event => setGrantLate(event.target.value === 'grant')}><option value="none">No exception</option><option value="grant">Grant makeup</option></Select></div>}</DenseSectionPanel>
    {absence && <DenseSectionPanel title="Lesson cancelled" actions={makeupId ? <Button onClick={() => onSchedule(makeupId)}>Schedule makeup</Button> : undefined}><DetailField label="Makeup" value={absence.makeupId ? 'Available' : 'Not granted'} /></DenseSectionPanel>}
    {error && <div role="alert" style={typography.bodySmall}>{error}</div>}
  </div>
}
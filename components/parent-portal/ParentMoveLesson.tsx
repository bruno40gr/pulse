'use client'

import { useMemo, useState } from 'react'
import { MakeupWeek } from '@/components/academy/PrivateMakeups'
import { ConfirmActionButton } from '@/components/ui/ConfirmActionButton'
import { DenseSectionPanel } from '@/components/academy/ui'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import { previewStudentName } from '@/lib/academy/academy-student-preview'
import type { PortalRecords } from '@/lib/academy/parent-portal-records'
import { SectionHeader, SectionHeading } from './SectionHeader'

type Lesson = PortalRecords['lessons'][number]
type Changes = { tenant: string; refresh: () => void }

async function request(tenant: string, lesson: Lesson, action: 'times' | 'cancel' | 'move', start?: string, signal?: AbortSignal) {
  const result = await fetch('/api/academy/parent-portal/lessons?tenant=' + encodeURIComponent(tenant), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ action, lesson: lesson.occurrenceId, version: lesson.options?.version, start }),
  })
  if (!result.ok) throw Error()
  return result.json()
}

export async function changeLesson({ tenant, refresh }: Changes, lesson: Lesson, action: 'cancel' | 'move', start?: string) {
  try {
    const saved = await request(tenant, lesson, action, start)
    if (saved.action !== action) throw Error()
    refresh()
    return null
  } catch { return 'Couldn’t confirm this change. Reload your lessons before trying again.' }
}

function when(start: string) {
  return formatScheduleDate(start.slice(0,10)) + ' · ' + formatScheduleTime(start.slice(11,16))
}

export function ParentMoveLesson({ backLabel, tenant, refresh, lesson, lessons, onBack }: Changes & {
  backLabel: string; lesson: Lesson; lessons: Lesson[]; onBack: () => void
}) {
  const [selected, select] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const source = useMemo(() => ({
    lessons: lessons.filter(item => item.id !== lesson.id && item.timezone === lesson.timezone).map(item => ({
      id: item.id, studentId: item.studentId, name: previewStudentName(item.student), subject: item.program,
      start: item.date + 'T' + item.time, minutes: item.duration, makeup: item.makeup,
    })),
    times: async (start: string, signal: AbortSignal) => (await request(tenant, lesson, 'times', start, signal)).times,
  }), [tenant, lesson, lessons])
  const original = lesson.date + 'T' + lesson.time
  const name = previewStudentName(lesson.student)
  return <>
    <SectionHeader onBack={onBack} backLabel={backLabel}><SectionHeading>Reschedule lesson</SectionHeading></SectionHeader>
    <MakeupWeek reschedule={source} tenant={tenant} view="parent" busy={busy} selected={selected}
      item={{ credit: lesson.occurrenceId, studentId: lesson.studentId, subject: lesson.program, student: name,
        minutes: lesson.duration, timezone: lesson.timezone, missed: original, location: '', expires: null, booking: null, scheduled: null }}
      onChoose={value => { select(value); setError('') }} onReset={() => { select(''); setError('') }}>
      <DenseSectionPanel title={name + ' · ' + lesson.program}>
        <p>{lesson.teacher} · {lesson.duration} min</p>
        <p>{when(original)}{selected && ' → ' + when(selected)}</p>
        {selected && <ConfirmActionButton disabled={busy} onClick={async () => {
          setBusy(true)
          setError(await changeLesson({ tenant, refresh: () => { onBack(); refresh() } }, lesson, 'move', selected) || '')
          setBusy(false)
        }}>Reschedule lesson</ConfirmActionButton>}
        {error && <p role="alert">{error}</p>}
      </DenseSectionPanel>
    </MakeupWeek>
  </>
}

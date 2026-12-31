'use client'

import { useMemo, useState } from 'react'
import { MakeupWeek } from '@/components/academy/PrivateMakeups'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DetailField } from '@/components/ui/DetailField'
import { Input } from '@/components/ui/Input'
import { Notice } from '@/components/ui/Notice'
import { Select } from '@/components/ui/Select'
import { DenseSectionPanel } from '@/components/academy/ui'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import { previewStudentName } from '@/lib/academy/academy-student-preview'
import type { PortalRecords } from '@/lib/academy/parent-portal-records'
import {
  formatFeeCents,
  lessonChangeScopeLabel,
  lessonChangeStatusBadge,
  lessonChangeStatusLabel,
  type LessonChangePreview,
  type LessonChangeRequestRecord,
  type LessonChangeScope,
} from '@/lib/academy/parent-lesson-changes'
import { colors, radius, spacing, typography } from '@/lib/tokens'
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
  return formatScheduleDate(start.slice(0, 10)) + ' · ' + formatScheduleTime(start.slice(11, 16))
}

const REQUEST_TIMES = Array.from({ length: 47 }, (_, index) => {
  const total = 9 * 60 + index * 15
  const hh = String(Math.floor(total / 60)).padStart(2, '0')
  const mm = String(total % 60).padStart(2, '0')
  return `${hh}:${mm}`
})

export function ParentMoveLesson({ backLabel, tenant, refresh, lesson, lessons, onBack }: Changes & {
  backLabel: string; lesson: Lesson; lessons: Lesson[]; onBack: () => void
}) {
  const timely = Boolean(lesson.options?.timely)
  const canUseInstantPicker = Boolean(lesson.options?.move && timely)
  const [scope, setScope] = useState<LessonChangeScope>('one_time')
  const [selected, select] = useState('')
  const [requestDate, setRequestDate] = useState(lesson.date)
  const [requestTime, setRequestTime] = useState(lesson.time)
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState<LessonChangePreview | null>(null)
  const [clientRequestId, setClientRequestId] = useState<string>('')
  const [verified, setVerified] = useState<LessonChangeRequestRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [staleConflict, setStaleConflict] = useState(false)

  const useInstantGrid = scope === 'one_time' && canUseInstantPicker
  const proposedStart = useInstantGrid ? selected : (requestDate && requestTime ? `${requestDate}T${requestTime}` : '')

  const source = useMemo(() => ({
    lessons: lessons.filter(item => item.id !== lesson.id && item.timezone === lesson.timezone).map(item => ({
      id: item.id, studentId: item.studentId, name: previewStudentName(item.student), subject: item.program,
      start: item.date + 'T' + item.time, minutes: item.duration, makeup: item.makeup,
    })),
    times: async (start: string, signal: AbortSignal) => (await request(tenant, lesson, 'times', start, signal)).times,
  }), [tenant, lesson, lessons])

  const original = lesson.date + 'T' + lesson.time
  const name = previewStudentName(lesson.student)

  async function loadPreview() {
    if (!proposedStart || busy) return
    setBusy(true)
    setError('')
    setStaleConflict(false)
    try {
      const response = await fetch(`/api/academy/parent-portal/lesson-changes?tenant=${encodeURIComponent(tenant)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'preview',
          lesson: lesson.occurrenceId,
          scope,
          changeType: 'move',
          proposedStart,
          note,
        }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok || !body?.ok) {
        setError(body?.error || 'Could not prepare a review for this change.')
        return
      }
      setPreview(body as LessonChangePreview)
      setClientRequestId(crypto.randomUUID())
    } catch {
      setError('Could not prepare a review for this change. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function confirmChange() {
    if (!preview || busy) return
    setBusy(true)
    setError('')
    setStaleConflict(false)
    const token = clientRequestId || crypto.randomUUID()
    if (!clientRequestId) setClientRequestId(token)
    try {
      const response = await fetch(`/api/academy/parent-portal/lesson-changes?tenant=${encodeURIComponent(tenant)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit',
          clientRequestId: token,
          lesson: lesson.occurrenceId,
          scope: preview.scope,
          changeType: preview.changeType,
          proposedStart: preview.proposedStart,
          version: preview.version,
          note,
        }),
      })
      const body = await response.json().catch(() => null)
      if (response.status === 409) {
        setStaleConflict(true)
        setError(body?.error || 'Schedule details or availability changed while you were reviewing. Your original lesson is still booked.')
        refresh()
        return
      }
      if (!response.ok || !body?.ok || !body?.request) {
        setError(body?.error || 'Could not confirm this change. Your original lesson remains booked.')
        return
      }
      setVerified(body.request as LessonChangeRequestRecord)
      refresh()
    } catch {
      setError('Could not confirm this change. Your original lesson remains booked.')
    } finally {
      setBusy(false)
    }
  }

  // Step 3: Verified result shown clearly to the parent
  if (verified) {
    return (
      <div style={{ display: 'grid', gap: spacing.lg }}>
        <SectionHeader onBack={onBack} backLabel={backLabel}>
          <SectionHeading>
            {verified.status === 'completed' ? 'Lesson rescheduled' : 'Request submitted'}
          </SectionHeading>
        </SectionHeader>
        <DenseSectionPanel
          title={`${name} · ${lesson.program}`}
          actions={<Badge variant={lessonChangeStatusBadge(verified.status)}>{lessonChangeStatusLabel(verified.status)}</Badge>}
        >
          <div style={{ display: 'grid', gap: spacing.md }}>
            <Notice variant={verified.status === 'completed' ? 'success' : 'info'}>
              {verified.outcomeSummary}
            </Notice>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: spacing.md }}>
              <DetailField label="Reference" value={verified.referenceCode} />
              <DetailField label="Scope" value={lessonChangeScopeLabel(verified.scope)} />
              <DetailField label="Original lesson" value={when(verified.originalStart)} />
              {verified.proposedStart && <DetailField label={verified.status === 'completed' ? 'New lesson' : 'Requested lesson'} value={when(verified.proposedStart)} />}
              <DetailField label="Fee" value={formatFeeCents(verified.feeCents)} />
              <DetailField label="Makeup credits" value={verified.creditEffect} />
            </div>
            <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
              <Button type="button" variant="primary" onClick={onBack}>{backLabel}</Button>
            </div>
          </div>
        </DenseSectionPanel>
      </div>
    )
  }

  // Step 2: Explicit pre-confirmation review (arrangements, policy, fees, credits, uncertainty, immediate vs approval)
  if (preview) {
    const isImmediate = preview.executionMode === 'immediate'
    return (
      <div style={{ display: 'grid', gap: spacing.lg }}>
        <SectionHeader onBack={() => { setPreview(null); setError(''); setStaleConflict(false) }} backLabel="Edit choice">
          <SectionHeading>Review lesson change</SectionHeading>
        </SectionHeader>
        <DenseSectionPanel
          title={`${name} · ${lesson.program}`}
          actions={
            <Badge variant={isImmediate ? 'success' : 'warning'}>
              {isImmediate ? 'Updates schedule immediately' : 'Requires staff approval'}
            </Badge>
          }
        >
          <div style={{ display: 'grid', gap: spacing.md }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: spacing.md }}>
              <DetailField label="Teacher & length" value={`${lesson.teacher} · ${lesson.duration} min`} />
              <DetailField label="Applies to" value={lessonChangeScopeLabel(preview.scope)} />
              <DetailField label="Original arrangement" value={when(preview.originalStart)} />
              {preview.proposedStart && <DetailField label="Proposed arrangement" value={when(preview.proposedStart)} />}
              <DetailField label="Fee" value={formatFeeCents(preview.feeCents)} />
              <DetailField label="Makeup credits" value={preview.creditEffect} />
            </div>

            <div
              style={{
                padding: spacing.md,
                borderRadius: radius.md,
                background: colors.backgroundSecondary,
                border: `1px solid ${colors.border}`,
                display: 'grid',
                gap: spacing.xs,
              }}
            >
              <strong style={{ fontSize: typography.sizeBase, color: colors.text }}>Policy & what happens next</strong>
              <p style={{ margin: 0, fontSize: typography.sizeBase, color: colors.textSecondary }}>{preview.policySummary}</p>
              {preview.uncertainty && (
                <p style={{ margin: 0, fontSize: typography.sizeSm, color: colors.warning }}>
                  {preview.uncertainty}
                </p>
              )}
              {note.trim() && (
                <p style={{ margin: 0, fontSize: typography.sizeSm, color: colors.textMuted }}>
                  Note to academy: “{note.trim()}”
                </p>
              )}
            </div>

            {error && <Notice variant="error">{error}</Notice>}

            <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' }}>
              {staleConflict ? (
                <Button type="button" variant="primary" disabled={busy} onClick={() => void loadPreview()}>
                  {busy ? 'Checking latest terms…' : 'Refresh updated terms'}
                </Button>
              ) : (
                <Button type="button" variant="primary" disabled={busy} onClick={() => void confirmChange()}>
                  {busy ? 'Confirming…' : isImmediate ? 'Confirm reschedule' : 'Submit request for approval'}
                </Button>
              )}
              <Button type="button" variant="secondary" disabled={busy} onClick={() => { setPreview(null); setError(''); setStaleConflict(false) }}>
                Edit choice
              </Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>
                Cancel
              </Button>
            </div>
          </div>
        </DenseSectionPanel>
      </div>
    )
  }

  // Step 1: Identify scope and proposed arrangement
  return (
    <div style={{ display: 'grid', gap: spacing.lg }}>
      <SectionHeader onBack={onBack} backLabel={backLabel}>
        <SectionHeading>Reschedule lesson</SectionHeading>
      </SectionHeader>

      <DenseSectionPanel title={`${name} · ${lesson.program}`}>
        <div style={{ display: 'grid', gap: spacing.md }}>
          <div style={{ display: 'flex', gap: spacing.md, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: typography.sizeBase, color: colors.textSecondary }}>
              {lesson.teacher} · {lesson.duration} min · Current: <strong>{when(original)}</strong>
            </span>
            {!timely && (
              <Badge variant="warning" size="sm">
                Within {lesson.options?.notice ?? 24}h notice · Staff approval required
              </Badge>
            )}
          </div>

          <div role="radiogroup" aria-label="Change scope" style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
            {([
              { key: 'one_time' as const, label: 'Just this lesson', detail: timely ? 'Updates right away if open' : 'Sends a request for staff review' },
              { key: 'recurring' as const, label: 'Every week going forward', detail: 'Sends a request for staff approval' },
            ]).map(option => {
              const active = scope === option.key
              return (
                <button
                  key={option.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => { setScope(option.key); setError(''); setPreview(null) }}
                  style={{
                    flex: '1 1 220px',
                    textAlign: 'left',
                    padding: `${spacing.sm} ${spacing.md}`,
                    borderRadius: radius.md,
                    border: `1.5px solid ${active ? colors.teal : colors.border}`,
                    background: active ? colors.surfaceMuted : colors.surface,
                    cursor: 'pointer',
                    fontFamily: typography.fontSans,
                    display: 'grid',
                    gap: 2,
                  }}
                >
                  <span style={{ fontSize: typography.sizeBase, fontWeight: typography.weightSemibold, color: colors.text }}>
                    {option.label}
                  </span>
                  <span style={{ fontSize: typography.sizeSm, color: colors.textMuted }}>{option.detail}</span>
                </button>
              )
            })}
          </div>
        </div>
      </DenseSectionPanel>

      {useInstantGrid ? (
        <MakeupWeek
          reschedule={source}
          tenant={tenant}
          view="parent"
          busy={busy}
          selected={selected}
          item={{
            credit: lesson.occurrenceId,
            studentId: lesson.studentId,
            subject: lesson.program,
            student: name,
            minutes: lesson.duration,
            timezone: lesson.timezone,
            missed: original,
            location: '',
            expires: null,
            booking: null,
            scheduled: null,
          }}
          onChoose={value => { select(value); setError('') }}
          onReset={() => { select(''); setError('') }}
        >
          <DenseSectionPanel title="Selected time">
            <div style={{ display: 'grid', gap: spacing.sm }}>
              <p style={{ margin: 0, fontSize: typography.sizeBase, color: colors.textSecondary }}>
                {when(original)}{selected ? ` → ${when(selected)}` : ' · Choose an open slot on the grid'}
              </p>
              {error && <Notice variant="error">{error}</Notice>}
              <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
                <Button type="button" variant="primary" disabled={!selected || busy} onClick={() => void loadPreview()}>
                  {busy ? 'Checking terms…' : 'Review change'}
                </Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>Cancel</Button>
              </div>
            </div>
          </DenseSectionPanel>
        </MakeupWeek>
      ) : (
        <DenseSectionPanel title={scope === 'recurring' ? 'Preferred weekly day & time' : 'Preferred new day & time'}>
          <div style={{ display: 'grid', gap: spacing.md }}>
            <p style={{ margin: 0, fontSize: typography.sizeBase, color: colors.textSecondary }}>
              {scope === 'recurring'
                ? 'Pick the first date and weekly time you would like going forward. Your current weekly lesson stays booked until academy staff confirm.'
                : `This lesson is within the ${lesson.options?.notice ?? 24}-hour notice window. Pick your preferred time and submit a request — your current lesson stays booked until staff confirm.`}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: spacing.md }}>
              <Input
                type="date"
                label={scope === 'recurring' ? 'Starting date' : 'Preferred date'}
                value={requestDate}
                onChange={event => { setRequestDate(event.target.value); setError('') }}
              />
              <Select
                label="Preferred start time"
                value={requestTime}
                onChange={event => { setRequestTime(event.target.value); setError('') }}
              >
                {REQUEST_TIMES.map(slot => (
                  <option key={slot} value={slot}>{formatScheduleTime(slot)}</option>
                ))}
              </Select>
            </div>
            <Input
              label="Optional note for academy staff"
              placeholder="e.g. Soccer practice moved to Thursdays"
              value={note}
              onChange={event => setNote(event.target.value)}
            />
            {error && <Notice variant="error">{error}</Notice>}
            <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
              <Button type="button" variant="primary" disabled={!proposedStart || busy} onClick={() => void loadPreview()}>
                {busy ? 'Checking terms…' : 'Review request'}
              </Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>Cancel</Button>
            </div>
          </div>
        </DenseSectionPanel>
      )}
    </div>
  )
}

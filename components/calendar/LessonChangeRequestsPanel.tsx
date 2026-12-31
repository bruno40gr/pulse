'use client'

import { CalendarClock } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { EmptyState } from '@/components/ui/EmptyState'
import { Input } from '@/components/ui/Input'
import { Notice } from '@/components/ui/Notice'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import {
  lessonChangeScopeLabel,
  lessonChangeStatusBadge,
  lessonChangeStatusLabel,
  type LessonChangeRequestRecord,
} from '@/lib/academy/parent-lesson-changes'
import { colors, radius, spacing, typography } from '@/lib/tokens'

function formatSlot(start: string) {
  return `${formatScheduleDate(start.slice(0, 10))} · ${formatScheduleTime(start.slice(11, 16))}`
}

export default function LessonChangeRequestsPanel({
  tenant,
  onPendingCountChange,
  onResolved,
}: {
  tenant: string
  onPendingCountChange?: (count: number) => void
  onResolved?: () => void
}) {
  const [requests, setRequests] = useState<LessonChangeRequestRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [declineId, setDeclineId] = useState<string | null>(null)
  const [declineReason, setDeclineReason] = useState('')

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!tenant) return
    try {
      const response = await fetch(`/api/academy/lesson-change-requests?tenant=${encodeURIComponent(tenant)}`, {
        cache: 'no-store',
        signal,
      })
      const body = await response.json().catch(() => null)
      if (!response.ok || !body?.ok) {
        if (!signal?.aborted) setError(body?.error || 'Lesson change requests could not be loaded.')
        return
      }
      if (!signal?.aborted) {
        const list: LessonChangeRequestRecord[] = Array.isArray(body.requests) ? body.requests : []
        setRequests(list)
        setError('')
        onPendingCountChange?.(list.filter(item => item.status === 'pending').length)
      }
    } catch {
      if (!signal?.aborted) setError('Lesson change requests could not be loaded.')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [tenant, onPendingCountChange])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  async function decide(requestId: string, action: 'approve' | 'decline', reason = '') {
    setBusyId(requestId)
    setError('')
    try {
      const response = await fetch(`/api/academy/lesson-change-requests?tenant=${encodeURIComponent(tenant)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, action, reason }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok || !body?.ok) {
        setError(body?.error || 'Could not update this request.')
        return
      }
      setDeclineId(null)
      setDeclineReason('')
      await load()
      onResolved?.()
    } catch {
      setError('Could not update this request.')
    } finally {
      setBusyId(null)
    }
  }

  const pending = requests.filter(item => item.status === 'pending')
  const resolved = requests.filter(item => item.status !== 'pending')

  return (
    <div style={{ display: 'grid', gap: spacing.xl }}>
      {error && <Notice variant="error">{error}</Notice>}

      <DenseSectionPanel
        title="Pending parent requests"
        actions={<Badge variant={pending.length > 0 ? 'warning' : 'neutral'} size="sm">{pending.length} pending</Badge>}
      >
        {loading ? (
          <p style={{ margin: 0, fontSize: typography.sizeBase, color: colors.textMuted }}>Loading requests…</p>
        ) : pending.length === 0 ? (
          <EmptyState variant="embedded" density="compact" icon={<CalendarClock />} title="No parent lesson change requests are waiting for review" />
        ) : (
          <div style={{ display: 'grid', gap: spacing.md }}>
            {pending.map(item => (
              <div
                key={item.id}
                style={{
                  display: 'grid',
                  gap: spacing.sm,
                  padding: spacing.md,
                  borderRadius: radius.md,
                  border: `1px solid ${colors.border}`,
                  background: colors.surface,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: typography.sizeBase, color: colors.text }}>
                      {item.studentName || 'Student'} · {item.program}
                    </strong>
                    <span style={{ fontSize: typography.sizeSm, color: colors.textMuted }}>{item.referenceCode}</span>
                    <Badge variant="info" size="sm">{lessonChangeScopeLabel(item.scope)}</Badge>
                  </div>
                  <Badge variant="warning" size="sm">Pending review</Badge>
                </div>

                <div style={{ fontSize: typography.sizeBase, color: colors.textSecondary }}>
                  <strong>{formatSlot(item.originalStart)}</strong>
                  {item.proposedStart ? ` → ${formatSlot(item.proposedStart)}` : ' · Cancellation'}
                  {item.teacher ? ` · ${item.teacher}` : ''}
                </div>

                <div style={{ fontSize: typography.sizeSm, color: colors.textMuted, display: 'grid', gap: 2 }}>
                  <span>Requested by {item.holderName || 'Account holder'}</span>
                  <span>{item.policySummary}</span>
                  {item.parentNote && <span>Parent note: “{item.parentNote}”</span>}
                </div>

                {declineId === item.id ? (
                  <div style={{ display: 'grid', gap: spacing.sm, marginTop: spacing.xs }}>
                    <Input
                      label="Reason shown to the parent"
                      placeholder="e.g. Teacher is booked at that time; original slot remains reserved."
                      value={declineReason}
                      onChange={event => setDeclineReason(event.target.value)}
                    />
                    <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={busyId === item.id || !declineReason.trim()}
                        onClick={() => void decide(item.id, 'decline', declineReason)}
                      >
                        {busyId === item.id ? 'Declining…' : 'Confirm decline'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => { setDeclineId(null); setDeclineReason('') }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', marginTop: spacing.xs }}>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={busyId === item.id}
                      onClick={() => void decide(item.id, 'approve')}
                    >
                      {busyId === item.id ? 'Approving…' : 'Approve & apply'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busyId === item.id}
                      onClick={() => { setDeclineId(item.id); setDeclineReason('') }}
                    >
                      Decline
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </DenseSectionPanel>

      {resolved.length > 0 && (
        <DenseSectionPanel title="Recent decisions">
          <div style={{ display: 'grid', gap: spacing.xs }}>
            {resolved.slice(0, 20).map(item => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.md,
                  flexWrap: 'wrap',
                  padding: `${spacing.sm} ${spacing.md}`,
                  borderRadius: radius.md,
                  background: colors.backgroundSecondary,
                }}
              >
                <div style={{ display: 'grid', gap: 2 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: typography.sizeSm, color: colors.text }}>
                      {item.studentName || 'Student'} · {item.program}
                    </strong>
                    <span style={{ fontSize: typography.sizeSm, color: colors.textMuted }}>{item.referenceCode}</span>
                  </div>
                  <span style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>{item.outcomeSummary}</span>
                </div>
                <Badge variant={lessonChangeStatusBadge(item.status)} size="sm">
                  {lessonChangeStatusLabel(item.status)}
                </Badge>
              </div>
            ))}
          </div>
        </DenseSectionPanel>
      )}
    </div>
  )
}

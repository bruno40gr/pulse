'use client'

import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Notice } from '@/components/ui/Notice'
import { DenseSectionPanel } from '@/components/academy/ui'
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

export function ParentLessonChangeRequests({
  tenant,
  studentId,
  onChanged,
}: {
  tenant: string
  studentId?: string
  onChanged?: () => void
}) {
  const [requests, setRequests] = useState<LessonChangeRequestRecord[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/academy/parent-portal/lesson-changes?tenant=${encodeURIComponent(tenant)}`, {
        cache: 'no-store',
        signal,
      })
      const body = await response.json().catch(() => null)
      if (!response.ok || !body?.ok) {
        if (!signal?.aborted) setLoaded(true)
        return
      }
      if (!signal?.aborted) {
        setRequests(Array.isArray(body.requests) ? body.requests : [])
        setLoaded(true)
      }
    } catch {
      if (!signal?.aborted) setLoaded(true)
    }
  }, [tenant])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  const visible = requests.filter(item => !studentId || item.studentId === studentId)
  if (!loaded || visible.length === 0) return null

  async function withdraw(requestId: string) {
    setBusyId(requestId)
    setError('')
    try {
      const response = await fetch(`/api/academy/parent-portal/lesson-changes?tenant=${encodeURIComponent(tenant)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'withdraw', requestId }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok || !body?.ok) {
        setError(body?.error || 'Could not withdraw this request.')
        return
      }
      await load()
      onChanged?.()
    } catch {
      setError('Could not withdraw this request.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <DenseSectionPanel title="Lesson change requests" headingLevel="h2">
      <div style={{ display: 'grid', gap: spacing.sm }}>
        {error && <Notice variant="error">{error}</Notice>}
        {visible.map(item => (
          <div
            key={item.id}
            style={{
              display: 'grid',
              gap: spacing.xs,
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
                <Badge variant="neutral" size="sm">{lessonChangeScopeLabel(item.scope)}</Badge>
              </div>
              <Badge variant={lessonChangeStatusBadge(item.status)} size="sm">
                {lessonChangeStatusLabel(item.status)}
              </Badge>
            </div>

            <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
              {formatSlot(item.originalStart)}
              {item.proposedStart ? ` → ${formatSlot(item.proposedStart)}` : ' · Cancellation'}
            </div>

            <p style={{ margin: 0, fontSize: typography.sizeSm, color: colors.textMuted }}>
              {item.outcomeSummary}
            </p>

            {item.status === 'pending' && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: spacing.xs }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busyId === item.id}
                  onClick={() => void withdraw(item.id)}
                >
                  {busyId === item.id ? 'Withdrawing…' : 'Withdraw request'}
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </DenseSectionPanel>
  )
}

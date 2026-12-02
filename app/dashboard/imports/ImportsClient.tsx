'use client'

import { useCallback, useEffect, useState } from 'react'
import { getActiveTenantId } from '@/lib/tenant'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { Badge, Button, EmptyState, Notice, PageContainer, PageHeader, ResponsiveDataTable, SurfacePanel, type DataTableColumn } from '@/components/ui'
import { Checkbox } from '@/components/ui/Checkbox'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import {
  importActionLabel,
  importStatusLabel,
  reviewCurrentLine,
  reviewProposedLine,
  reviewSourceLine,
  type ReviewRowView,
} from '@/lib/opus-import/format'
import type { ImportAction, ImportBatchState, ImportRowState } from '@/lib/opus-import/model'
import { colors, spacing, typography } from '@/lib/tokens'

type Batch = {
  id: string
  report_type: 'attendance' | 'subscriptions'
  status: ImportBatchState
  file_name: string
  row_count: number
  summary: Record<string, unknown> | null
  created_at: string
  committed_at: string | null
}

type ReviewRow = ReviewRowView & {
  id: string
  row_number: number
  source_client_id: string
  source_subscription_id: string | null
  target_name: string | null
}

type Review = { batch: Batch; rows: ReviewRow[] }

const statusVariant = (status: string) => status === 'applied' || status === 'committed'
  ? 'success'
  : status === 'failed' || status === 'committed_with_errors'
    ? 'error'
    : status === 'review' || status === 'awaiting_review'
      ? 'warning'
      : 'neutral'

function dateLabel(value: string | null) {
  if (!value) return ''
  return new Date(value).toLocaleString()
}

function batchStatusLabel(status: string) {
  const label = status.replaceAll('_', ' ')
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export default function ImportsClient() {
  const tenantId = getActiveTenantId()
  const mobile = useMediaQuery('(max-width: 760px)')
  const [batches, setBatches] = useState<Batch[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [review, setReview] = useState<Review | null>(null)
  const [loading, setLoading] = useState(true)
  const [reviewLoading, setReviewLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [approving, setApproving] = useState(false)
  const [approveNewEnrollments, setApproveNewEnrollments] = useState(false)

  const loadBatches = useCallback(async () => {
    const response = await fetch(`/api/imports/opus?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store' })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new Error(data?.error || 'Imports could not be loaded.')
    return (data?.batches || []) as Batch[]
  }, [tenantId])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    loadBatches()
      .then(next => { if (!cancelled) { setBatches(next); setError('') } })
      .catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'Imports could not be loaded.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [loadBatches])

  const openBatch = useCallback(async (id: string) => {
    setSelectedId(id)
    setReviewLoading(true)
    setError('')
    setNotice('')
    setApproveNewEnrollments(false)
    try {
      const response = await fetch(`/api/imports/opus/${id}/review?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store' })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'Import review could not be loaded.')
      setReview(data as Review)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import review could not be loaded.')
      setReview(null)
    } finally {
      setReviewLoading(false)
    }
  }, [tenantId])

  async function approve() {
    if (!review?.batch.id || approving) return
    setApproving(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch(`/api/imports/opus/${review.batch.id}/approve?tenant=${encodeURIComponent(tenantId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approve_new_enrollments: approveNewEnrollments }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'The import could not be committed.')
      const message = `Import committed. ${data?.summary?.applied || 0} changes applied, ${data?.summary?.review || 0} still need review.`
      setBatches(await loadBatches())
      await openBatch(review.batch.id)
      setNotice(message)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The import could not be committed.')
    } finally {
      setApproving(false)
    }
  }

  const desktopBatchColumns: DataTableColumn<Batch, never>[] = [
    {
      id: 'file', header: 'Import', width: 'minmax(0, 1fr)',
      render: batch => <div><strong style={{ color: colors.text }}>{batch.file_name}</strong><div style={{ ...typography.helper, color: colors.textMuted, marginTop: spacing.xs }}>{batch.report_type === 'attendance' ? 'Attendance' : 'Subscriptions'} · {batch.row_count} rows</div></div>,
    },
    { id: 'status', header: 'Status', width: '120px', render: batch => <Badge variant={statusVariant(batch.status)} size="sm">{batchStatusLabel(batch.status)}</Badge> },
    { id: 'created', header: 'Uploaded', width: '100px', render: batch => <span style={{ color: colors.textSecondary }}>{new Date(batch.created_at).toLocaleDateString()}</span> },
  ]

  const mobileBatchColumns: DataTableColumn<Batch, never>[] = [{
    id: 'file', header: 'Import', width: 'minmax(0, 1fr)',
    render: batch => <div style={{ display: 'grid', gap: spacing.xs }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm }}>
        <strong style={{ color: colors.text, minWidth: 0, overflowWrap: 'anywhere' }}>{batch.file_name}</strong>
        <Badge variant={statusVariant(batch.status)} size="sm">{batchStatusLabel(batch.status)}</Badge>
      </div>
      <span style={{ ...typography.helper, color: colors.textMuted }}>{batch.report_type === 'attendance' ? 'Attendance' : 'Subscriptions'} · {batch.row_count} rows · {new Date(batch.created_at).toLocaleDateString()}</span>
    </div>,
  }]
  const batchColumns = mobile ? mobileBatchColumns : desktopBatchColumns

  const desktopReviewColumns: DataTableColumn<ReviewRow, never>[] = [
    {
      id: 'student', header: 'Student', width: 'minmax(160px, 1.1fr)',
      render: row => <div><strong style={{ color: colors.text }}>{row.target_name || `Client ${row.source_client_id}`}</strong><div style={{ ...typography.helper, color: colors.textMuted, marginTop: spacing.xs }}>{reviewSourceLine(row)}</div></div>,
    },
    { id: 'change', header: 'Change', width: '170px', render: row => <div style={{ display: 'grid', gap: spacing.xs }}><span>{importActionLabel(row.action as ImportAction)}</span>{row.action !== 'review' && <Badge variant={statusVariant(row.status)} size="sm">{importStatusLabel(row.status as ImportRowState)}</Badge>}</div> },
    { id: 'current', header: 'Current', width: 'minmax(150px, 1fr)', render: row => <span style={{ color: colors.textSecondary }}>{reviewCurrentLine(row)}</span> },
    { id: 'proposed', header: 'After approval', width: 'minmax(150px, 1fr)', render: row => <span style={{ color: row.action === 'review' ? colors.warning : colors.text }}>{reviewProposedLine(row)}</span> },
    { id: 'issue', header: 'Review note', width: 'minmax(180px, 1.3fr)', render: row => <span style={{ color: row.issues?.length ? colors.error : colors.textMuted }}>{row.issues?.map(issue => issue.message).join(' · ') || '—'}</span> },
  ]

  const mobileReviewColumns: DataTableColumn<ReviewRow, never>[] = [
    {
      id: 'student', header: 'Student', width: 'minmax(0, 1fr)',
      render: row => <div style={{ display: 'grid', gap: spacing.xs }}>
        <strong style={{ color: colors.text }}>{row.target_name || `Client ${row.source_client_id}`}</strong>
        <span style={{ ...typography.helper, color: colors.textMuted }}>{reviewSourceLine(row)}</span>
        {row.action !== 'review' && reviewCurrentLine(row) !== '—' && <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>{reviewCurrentLine(row)}</span>}
        {row.action !== 'review' && <span style={{ ...typography.bodySmall, color: colors.text }}>After approval: {reviewProposedLine(row)}</span>}
        {!!row.issues?.length && <span style={{ ...typography.helper, color: colors.error }}>{row.issues.map(issue => issue.message).join(' · ')}</span>}
      </div>,
    },
    { id: 'change', header: 'Change', width: '112px', render: row => <div style={{ display: 'grid', gap: spacing.xs }}><span>{importActionLabel(row.action as ImportAction)}</span>{row.action !== 'review' && <Badge variant={statusVariant(row.status)} size="sm">{importStatusLabel(row.status as ImportRowState)}</Badge>}</div> },
  ]
  const reviewColumns = mobile ? mobileReviewColumns : desktopReviewColumns

  const pendingCreates = review?.rows.filter(row => row.action === 'create_subscription' && row.status !== 'applied').length || 0

  return <PageContainer>
    <PageHeader title="Imports" />
    {error && <Notice variant="error" style={{ marginBottom: spacing.lg }}>{error}</Notice>}
    {notice && <Notice variant="success" style={{ marginBottom: spacing.lg }}>{notice}</Notice>}
    {loading ? <LoadingSkeleton label="Loading imports" variant="cards" rows={3} /> : <SurfacePanel padding="0">
      <ResponsiveDataTable rows={batches} columns={batchColumns} getRowKey={batch => batch.id} ariaLabel="Import batches" emptyContent={<EmptyState title="No imports yet" description="Opus1 uploads will appear here for review." />} onRowClick={batch => void openBatch(batch.id)} getRowStyle={batch => batch.id === selectedId ? { background: colors.surfaceMuted } : undefined} minDesktopWidth={0} stickyHeaderOffset={0} />
    </SurfacePanel>}

    {reviewLoading && <div style={{ marginTop: spacing.xl }}><LoadingSkeleton label="Loading import review" /></div>}
    {review && !reviewLoading && <section style={{ marginTop: spacing['3xl'] }} aria-label="Import review">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.lg, flexWrap: 'wrap', marginBottom: spacing.lg }}>
        <div>
          <h2 style={{ ...typography.h2, color: colors.text, margin: 0 }}>{review.batch.file_name}</h2>
          <p style={{ ...typography.bodySmall, color: colors.textSecondary, margin: `${spacing.xs} 0 0` }}>{review.batch.report_type === 'attendance' ? 'Attendance' : 'Subscriptions'} · {review.batch.row_count} rows · Uploaded {dateLabel(review.batch.created_at)}</p>
        </div>
        <div style={{ display: 'grid', gap: spacing.sm, justifyItems: 'end' }}>
          {pendingCreates > 0 && <Checkbox checked={approveNewEnrollments} onChange={event => setApproveNewEnrollments(event.target.checked)} label={`Include ${pendingCreates} new subscription${pendingCreates === 1 ? '' : 's'}`} />}
          <Button onClick={() => void approve()} disabled={approving || review.batch.status === 'committing'}>{approving ? 'Approving…' : 'Approve changes'}</Button>
        </div>
      </div>
      <SurfacePanel padding="0">
        <ResponsiveDataTable rows={review.rows} columns={reviewColumns} getRowKey={row => row.id} ariaLabel="Import rows" emptyContent="No rows in this import." minDesktopWidth={0} stickyHeaderOffset={0} />
      </SurfacePanel>
    </section>}
  </PageContainer>
}


'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { getActiveTenantId } from '@/lib/tenant'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { Badge, Button, EmptyState, Input, Notice, PageContainer, PageHeader, ResponsiveDataTable, Select, SurfacePanel, type DataTableColumn } from '@/components/ui'
import { Disclosure } from '@/components/ui/Disclosure'
import { Switch } from '@/components/ui/Switch'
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
  source?: 'connection' | 'link' | 'manual'
}

type ReviewRow = ReviewRowView & {
  id: string
  row_number: number
  source_client_id: string
  source_subscription_id: string | null
  target_name: string | null
}

type Review = { batch: Batch; rows: ReviewRow[] }

type AgentLink = {
  id: string
  report_type: 'attendance' | 'subscriptions'
  created_at: string
  expires_at: string
  used_at: string | null
}

type CreatedAgentLink = { url: string; link: AgentLink }

type AgentConnection = {
  id: string
  report_type: 'attendance' | 'subscriptions'
  created_at: string
  last_used_at: string | null
}

type CreatedAgentConnection = { connection: AgentConnection; token: string }

type ImportSchedule = {
  enabled: boolean
  frequency: 'interval' | 'daily' | 'twice_daily' | 'custom'
  intervalHours: number | null
  times: string[]
  timezone: string
}

const defaultSchedule: ImportSchedule = {
  enabled: false,
  frequency: 'twice_daily',
  intervalHours: null,
  times: ['14:05', '21:05'],
  timezone: 'America/Los_Angeles',
}

function scheduleChoice(schedule: ImportSchedule): string {
  if (schedule.frequency === 'interval') return schedule.intervalHours === 1 ? 'hourly' : `every_${schedule.intervalHours}_hours`
  return schedule.frequency
}

function scheduleLabel(schedule: ImportSchedule): string {
  if (!schedule.enabled) return 'Off'
  if (schedule.frequency === 'interval') return `Every ${schedule.intervalHours === 1 ? 'hour' : `${schedule.intervalHours} hours`} · ${schedule.times[0]} PT`
  if (schedule.frequency === 'daily') return `Daily · ${schedule.times[0]} PT`
  if (schedule.frequency === 'twice_daily') return `Twice daily · ${schedule.times.join(', ')} PT`
  return `Custom · ${schedule.times.join(', ')} PT`
}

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

function batchSourceLabel(source: Batch['source']) {
  if (source === 'connection') return 'Connection'
  if (source === 'link') return 'Link'
  return 'Manual'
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
  const [approveNewEnrollments, setApproveNewEnrollments] = useState(true)
  const [links, setLinks] = useState<AgentLink[]>([])
  const [linksLoading, setLinksLoading] = useState(true)
  const [linkReportType, setLinkReportType] = useState<'attendance' | 'subscriptions'>('attendance')
  const [createdLink, setCreatedLink] = useState<CreatedAgentLink | null>(null)
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkError, setLinkError] = useState('')
  const [linkNotice, setLinkNotice] = useState('')
  const [connections, setConnections] = useState<AgentConnection[]>([])
  const [connectionsLoading, setConnectionsLoading] = useState(true)
  const [connectionReportType, setConnectionReportType] = useState<'attendance' | 'subscriptions'>('attendance')
  const [createdConnection, setCreatedConnection] = useState<CreatedAgentConnection | null>(null)
  const [connectionBusy, setConnectionBusy] = useState(false)
  const [connectionError, setConnectionError] = useState('')
  const [connectionNotice, setConnectionNotice] = useState('')
  const [schedule, setSchedule] = useState<ImportSchedule>(defaultSchedule)
  const [scheduleLoading, setScheduleLoading] = useState(true)
  const [scheduleBusy, setScheduleBusy] = useState(false)
  const [scheduleError, setScheduleError] = useState('')
  const [scheduleNotice, setScheduleNotice] = useState('')
  const [nextRunAt, setNextRunAt] = useState<string | null>(null)
  const reviewSection = useRef<HTMLElement>(null)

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

  const loadLinks = useCallback(async () => {
    const response = await fetch(`/api/imports/opus/links?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store' })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new Error(data?.error || 'Agent links could not be loaded.')
    return (data?.links || []) as AgentLink[]
  }, [tenantId])

  useEffect(() => {
    let cancelled = false
    setLinksLoading(true)
    loadLinks()
      .then(next => { if (!cancelled) { setLinks(next); setLinkError('') } })
      .catch(cause => { if (!cancelled) setLinkError(cause instanceof Error ? cause.message : 'Agent links could not be loaded.') })
      .finally(() => { if (!cancelled) setLinksLoading(false) })
    return () => { cancelled = true }
  }, [loadLinks])

  const loadConnections = useCallback(async () => {
    const response = await fetch(`/api/imports/opus/connections?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store' })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new Error(data?.error || 'Agent connections could not be loaded.')
    return (data?.connections || []) as AgentConnection[]
  }, [tenantId])

  useEffect(() => {
    let cancelled = false
    setConnectionsLoading(true)
    loadConnections()
      .then(next => { if (!cancelled) { setConnections(next); setConnectionError('') } })
      .catch(cause => { if (!cancelled) setConnectionError(cause instanceof Error ? cause.message : 'Agent connections could not be loaded.') })
      .finally(() => { if (!cancelled) setConnectionsLoading(false) })
    return () => { cancelled = true }
  }, [loadConnections])

  useEffect(() => {
    let cancelled = false
    setScheduleLoading(true)
    fetch(`/api/imports/opus/schedule?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store' })
      .then(async response => {
        const data = await response.json().catch(() => null)
        if (!response.ok) throw new Error(data?.error || 'Import schedule could not be loaded.')
        if (cancelled) return
        setSchedule(data?.schedule || defaultSchedule)
        setNextRunAt(typeof data?.next_run_at === 'string' ? data.next_run_at : null)
        setScheduleError('')
      })
      .catch(cause => { if (!cancelled) setScheduleError(cause instanceof Error ? cause.message : 'Import schedule could not be loaded.') })
      .finally(() => { if (!cancelled) setScheduleLoading(false) })
    return () => { cancelled = true }
  }, [tenantId])

  useEffect(() => {
    if (review && !reviewLoading) reviewSection.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [review, reviewLoading])

  async function createLink() {
    if (linkBusy) return
    setLinkBusy(true)
    setLinkError('')
    setLinkNotice('')
    try {
      const response = await fetch(`/api/imports/opus/links?tenant=${encodeURIComponent(tenantId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ report_type: linkReportType }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'Agent link could not be created.')
      const next = data as CreatedAgentLink
      setCreatedLink(next)
      setLinks(current => [next.link, ...current])
      setLinkNotice('Link created. Copy it now; it expires in 20 minutes.')
    } catch (cause) {
      setLinkError(cause instanceof Error ? cause.message : 'Agent link could not be created.')
    } finally {
      setLinkBusy(false)
    }
  }

  async function copyLink() {
    if (!createdLink) return
    try {
      await navigator.clipboard.writeText(createdLink.url)
      setLinkNotice('Link copied.')
    } catch {
      setLinkNotice('Copy the link from the field above.')
    }
  }

  async function revokeLink(id: string) {
    setLinkBusy(true)
    setLinkError('')
    try {
      const response = await fetch(`/api/imports/opus/links/${id}?tenant=${encodeURIComponent(tenantId)}`, { method: 'DELETE' })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'Agent link could not be revoked.')
      setLinks(current => current.filter(link => link.id !== id))
      if (createdLink?.link.id === id) setCreatedLink(null)
      setLinkNotice('Link revoked.')
    } catch (cause) {
      setLinkError(cause instanceof Error ? cause.message : 'Agent link could not be revoked.')
    } finally {
      setLinkBusy(false)
    }
  }

  async function createConnection() {
    if (connectionBusy) return
    setConnectionBusy(true)
    setConnectionError('')
    setConnectionNotice('')
    try {
      const response = await fetch(`/api/imports/opus/connections?tenant=${encodeURIComponent(tenantId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ report_type: connectionReportType }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'Agent connection could not be created.')
      const next = data as CreatedAgentConnection
      setCreatedConnection(next)
      setConnections(current => [next.connection, ...current])
      setConnectionNotice('Connection created. Copy the token now; it will not be shown again.')
    } catch (cause) {
      setConnectionError(cause instanceof Error ? cause.message : 'Agent connection could not be created.')
    } finally {
      setConnectionBusy(false)
    }
  }

  async function copyConnectionToken() {
    if (!createdConnection) return
    try {
      await navigator.clipboard.writeText(createdConnection.token)
      setConnectionNotice('Connection token copied.')
    } catch {
      setConnectionNotice('Copy the token from the field above.')
    }
  }

  async function revokeConnection(id: string) {
    setConnectionBusy(true)
    setConnectionError('')
    try {
      const response = await fetch(`/api/imports/opus/connections/${id}?tenant=${encodeURIComponent(tenantId)}`, { method: 'DELETE' })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'Agent connection could not be revoked.')
      setConnections(current => current.filter(connection => connection.id !== id))
      if (createdConnection?.connection.id === id) setCreatedConnection(null)
      setConnectionNotice('Connection revoked.')
    } catch (cause) {
      setConnectionError(cause instanceof Error ? cause.message : 'Agent connection could not be revoked.')
    } finally {
      setConnectionBusy(false)
    }
  }

  function changeScheduleChoice(value: string) {
    setScheduleNotice('')
    setSchedule(current => {
      const first = current.times[0] || '14:05'
      if (value === 'hourly') return { ...current, frequency: 'interval', intervalHours: 1, times: [first] }
      if (value === 'every_2_hours') return { ...current, frequency: 'interval', intervalHours: 2, times: [first] }
      if (value === 'every_4_hours') return { ...current, frequency: 'interval', intervalHours: 4, times: [first] }
      if (value === 'every_6_hours') return { ...current, frequency: 'interval', intervalHours: 6, times: [first] }
      if (value === 'daily') return { ...current, frequency: 'daily', intervalHours: null, times: [first] }
      if (value === 'twice_daily') return { ...current, frequency: 'twice_daily', intervalHours: null, times: [first, current.times[1] || '21:05'] }
      return { ...current, frequency: 'custom', intervalHours: null, times: current.times.length ? current.times : [first] }
    })
  }

  function changeScheduleTime(index: number, value: string) {
    setScheduleNotice('')
    setSchedule(current => ({ ...current, times: current.times.map((time, item) => item === index ? value : time) }))
  }

  function addScheduleTime() {
    setSchedule(current => current.times.length >= 4 ? current : { ...current, times: [...current.times, '21:05'] })
  }

  function removeScheduleTime(index: number) {
    setSchedule(current => current.times.length <= 1 ? current : { ...current, times: current.times.filter((_, item) => item !== index) })
  }

  async function saveSchedule() {
    setScheduleBusy(true)
    setScheduleError('')
    setScheduleNotice('')
    try {
      const response = await fetch(`/api/imports/opus/schedule?tenant=${encodeURIComponent(tenantId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...schedule, interval_hours: schedule.intervalHours }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'Import schedule could not be saved.')
      setSchedule(data.schedule || schedule)
      setNextRunAt(typeof data?.next_run_at === 'string' ? data.next_run_at : null)
      setScheduleNotice('Schedule saved.')
    } catch (cause) {
      setScheduleError(cause instanceof Error ? cause.message : 'Import schedule could not be saved.')
    } finally {
      setScheduleBusy(false)
    }
  }

  const openBatch = useCallback(async (id: string) => {
    setSelectedId(id)
    setReviewLoading(true)
    setError('')
    setNotice('')
    setApproveNewEnrollments(true)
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
    { id: 'source', header: 'Source', width: '100px', render: batch => <span style={{ color: colors.textSecondary }}>{batchSourceLabel(batch.source)}</span> },
    { id: 'created', header: 'Uploaded', width: '100px', render: batch => <span style={{ color: colors.textSecondary }}>{new Date(batch.created_at).toLocaleDateString()}</span> },
  ]

  const mobileBatchColumns: DataTableColumn<Batch, never>[] = [{
    id: 'file', header: 'Import', width: 'minmax(0, 1fr)',
    render: batch => <div style={{ display: 'grid', gap: spacing.xs }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm }}>
        <strong style={{ color: colors.text, minWidth: 0, overflowWrap: 'anywhere' }}>{batch.file_name}</strong>
        <Badge variant={statusVariant(batch.status)} size="sm">{batchStatusLabel(batch.status)}</Badge>
      </div>
      <span style={{ ...typography.helper, color: colors.textMuted }}>{batch.report_type === 'attendance' ? 'Attendance' : 'Subscriptions'} · {batch.row_count} rows · {batchSourceLabel(batch.source)} · {new Date(batch.created_at).toLocaleDateString()}</span>
    </div>,
  }]
  const batchColumns = mobile ? mobileBatchColumns : desktopBatchColumns

  const desktopReviewColumns: DataTableColumn<ReviewRow, never>[] = [
    {
      id: 'student', header: 'Student', width: 'minmax(160px, 1.1fr)',
      render: row => <div><strong style={{ color: colors.text }}>{row.target_name || `Client ${row.source_client_id}`}</strong><div style={{ ...typography.helper, color: colors.textMuted, marginTop: spacing.xs }}>{reviewSourceLine(row)}</div></div>,
    },
    { id: 'change', header: 'Change', width: '170px', render: row => <div style={{ display: 'grid', gap: spacing.xs }}><span>{importActionLabel(row.action as ImportAction, row.proposed_value)}</span>{row.action !== 'review' && <Badge variant={statusVariant(row.status)} size="sm">{importStatusLabel(row.status as ImportRowState)}</Badge>}</div> },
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
    { id: 'change', header: 'Change', width: '112px', render: row => <div style={{ display: 'grid', gap: spacing.xs }}><span>{importActionLabel(row.action as ImportAction, row.proposed_value)}</span>{row.action !== 'review' && <Badge variant={statusVariant(row.status)} size="sm">{importStatusLabel(row.status as ImportRowState)}</Badge>}</div> },
  ]
  const reviewColumns = mobile ? mobileReviewColumns : desktopReviewColumns

  const pendingCreates = review?.rows.filter(row => row.action === 'create_subscription' && row.status !== 'applied').length || 0

  return <PageContainer>
    <PageHeader title="Imports" />
    <section aria-label="Agent import access" style={{ marginBottom: spacing.lg }}>
      <SurfacePanel style={{ display: 'grid', gap: spacing.md }}>
        <h2 style={{ ...typography.h2, color: colors.text, margin: 0 }}>Agent access</h2>
        <h3 style={{ fontSize: typography.sizeLg, fontWeight: typography.weightBold, color: colors.text, margin: 0 }}>Automation connection</h3>
        <div style={{ display: 'flex', alignItems: 'end', gap: spacing.sm, flexWrap: 'wrap' }}>
          <Select label="Report" value={connectionReportType} disabled={connectionBusy} onChange={event => setConnectionReportType(event.target.value as 'attendance' | 'subscriptions')} style={{ minWidth: 180 }}>
            <option value="attendance">Attendance</option>
            <option value="subscriptions">Subscriptions</option>
          </Select>
          <Button onClick={() => void createConnection()} disabled={connectionBusy}>{connectionBusy ? 'Creating…' : 'Create connection'}</Button>
        </div>
        {connectionError && <Notice variant="error">{connectionError}</Notice>}
        {connectionNotice && <Notice variant="success">{connectionNotice}</Notice>}
        {createdConnection && <div style={{ display: 'grid', gap: spacing.sm }}>
          <Input readOnly label="Connection token" value={createdConnection.token} />
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
            <Button variant="secondary" size="sm" onClick={() => void copyConnectionToken()}>Copy token</Button>
            <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>Store this token now. It cannot be shown again.</span>
          </div>
        </div>}
        {connectionsLoading ? <LoadingSkeleton label="Loading agent connections" variant="cards" rows={1} /> : connections.length > 0 && <div style={{ display: 'grid', gap: spacing.sm }}>
          {connections.map(connection => <div key={connection.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap', padding: `${spacing.sm} 0`, borderTop: `1px solid ${colors.borderLight}` }}>
            <span style={{ ...typography.bodySmall, color: colors.text }}>{connection.report_type === 'attendance' ? 'Attendance' : 'Subscriptions'} · {connection.last_used_at ? `last used ${dateLabel(connection.last_used_at)}` : 'never used'}</span>
            <Button variant="secondary" size="sm" disabled={connectionBusy} onClick={() => void revokeConnection(connection.id)}>Revoke</Button>
          </div>)}
        </div>}
        <Disclosure summary={scheduleLoading ? 'Schedule' : `Schedule · ${scheduleLabel(schedule)}`}>
          {scheduleLoading ? <div style={{ paddingTop: spacing.md }}><LoadingSkeleton label="Loading import schedule" variant="cards" rows={1} /></div> : <div style={{ display: 'grid', gap: spacing.md, paddingTop: spacing.md }}>
            {scheduleError && <Notice variant="error">{scheduleError}</Notice>}
            {scheduleNotice && <Notice variant="success">{scheduleNotice}</Notice>}
            <div style={{ display: 'flex', alignItems: 'end', gap: spacing.sm, flexWrap: 'wrap' }}>
              <Select label="Repeat" value={scheduleChoice(schedule)} disabled={scheduleBusy || scheduleLoading} onChange={event => changeScheduleChoice(event.target.value)} style={{ minWidth: 190 }}>
                <option value="hourly">Every hour</option>
                <option value="every_2_hours">Every 2 hours</option>
                <option value="every_4_hours">Every 4 hours</option>
                <option value="every_6_hours">Every 6 hours</option>
                <option value="twice_daily">Twice daily</option>
                <option value="daily">Once daily</option>
                <option value="custom">Custom times</option>
              </Select>
              {schedule.frequency !== 'custom' && schedule.frequency !== 'twice_daily' && <Input label={schedule.frequency === 'daily' ? 'Time (PT)' : 'Start time (PT)'} type="time" value={schedule.times[0] || '14:05'} disabled={scheduleBusy} onChange={event => changeScheduleTime(0, event.target.value)} style={{ width: 150 }} />}
            </div>
            {schedule.frequency === 'twice_daily' && <div style={{ display: 'flex', alignItems: 'end', gap: spacing.sm, flexWrap: 'wrap' }}>
              <Input label="First run (PT)" type="time" value={schedule.times[0] || '14:05'} disabled={scheduleBusy} onChange={event => changeScheduleTime(0, event.target.value)} style={{ width: 150 }} />
              <Input label="Second run (PT)" type="time" value={schedule.times[1] || '21:05'} disabled={scheduleBusy} onChange={event => changeScheduleTime(1, event.target.value)} style={{ width: 150 }} />
            </div>}
            {schedule.frequency === 'custom' && <div style={{ display: 'grid', gap: spacing.sm }}>
              {schedule.times.map((time, index) => <div key={index} style={{ display: 'flex', alignItems: 'end', gap: spacing.sm, flexWrap: 'wrap' }}>
                <Input label={`Time ${index + 1} (PT)`} type="time" value={time} disabled={scheduleBusy} onChange={event => changeScheduleTime(index, event.target.value)} style={{ width: 150 }} />
                {schedule.times.length > 1 && <Button variant="secondary" size="sm" disabled={scheduleBusy} onClick={() => removeScheduleTime(index)}>Remove</Button>}
              </div>)}
              {schedule.times.length < 4 && <div><Button variant="secondary" size="sm" disabled={scheduleBusy} onClick={addScheduleTime}>Add time</Button></div>}
            </div>}
            <Switch label="Enabled" checked={schedule.enabled} disabled={scheduleBusy || scheduleLoading} onChange={event => setSchedule(current => ({ ...current, enabled: event.target.checked }))} />
            <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' }}>
              <Button onClick={() => void saveSchedule()} disabled={scheduleBusy || scheduleLoading}>{scheduleBusy ? 'Saving…' : 'Save schedule'}</Button>
              {schedule.enabled && nextRunAt && <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>Next run {dateLabel(nextRunAt)}</span>}
            </div>
          </div>}
        </Disclosure>
        <Disclosure summary="One-time link · 20 minutes">
          <div style={{ display: 'grid', gap: spacing.md, paddingTop: spacing.md }}>
            <div style={{ display: 'flex', alignItems: 'end', gap: spacing.sm, flexWrap: 'wrap' }}>
              <Select label="Report" value={linkReportType} disabled={linkBusy} onChange={event => setLinkReportType(event.target.value as 'attendance' | 'subscriptions')} style={{ minWidth: 180 }}>
                <option value="attendance">Attendance</option>
                <option value="subscriptions">Subscriptions</option>
              </Select>
              <Button onClick={() => void createLink()} disabled={linkBusy}>{linkBusy ? 'Creating…' : 'Create link'}</Button>
            </div>
            {linkError && <Notice variant="error">{linkError}</Notice>}
            {linkNotice && <Notice variant="success">{linkNotice}</Notice>}
            {createdLink && <div style={{ display: 'grid', gap: spacing.sm }}>
              <Input readOnly label="Agent link" value={createdLink.url} />
              <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                <Button variant="secondary" size="sm" onClick={() => void copyLink()}>Copy link</Button>
                <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>Expires {dateLabel(createdLink.link.expires_at)}</span>
              </div>
            </div>}
            {linksLoading ? <LoadingSkeleton label="Loading agent links" variant="cards" rows={1} /> : links.length > 0 && <div style={{ display: 'grid', gap: spacing.sm }}>
              {links.map(link => <div key={link.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap', padding: `${spacing.sm} 0`, borderTop: `1px solid ${colors.borderLight}` }}>
                <span style={{ ...typography.bodySmall, color: colors.text }}>{link.report_type === 'attendance' ? 'Attendance' : 'Subscriptions'} · expires {dateLabel(link.expires_at)}</span>
                <Button variant="secondary" size="sm" disabled={linkBusy} onClick={() => void revokeLink(link.id)}>Revoke</Button>
              </div>)}
            </div>}
          </div>
        </Disclosure>
      </SurfacePanel>
    </section>
    {error && <Notice variant="error" style={{ marginBottom: spacing.lg }}>{error}</Notice>}
    {notice && <Notice variant="success" style={{ marginBottom: spacing.lg }}>{notice}</Notice>}
    {loading ? <LoadingSkeleton label="Loading imports" variant="cards" rows={3} /> : <SurfacePanel padding="0">
      <ResponsiveDataTable rows={batches} columns={batchColumns} getRowKey={batch => batch.id} ariaLabel="Import batches" emptyContent={<EmptyState title="No imports yet" description="Opus1 uploads will appear here for review." />} onRowClick={batch => void openBatch(batch.id)} getRowStyle={batch => batch.id === selectedId ? { background: colors.surfaceMuted } : undefined} minDesktopWidth={0} stickyHeaderOffset={0} />
    </SurfacePanel>}

    {reviewLoading && <div style={{ marginTop: spacing.xl }}><LoadingSkeleton label="Loading import review" /></div>}
    {review && !reviewLoading && <section ref={reviewSection} style={{ marginTop: spacing['3xl'], scrollMarginTop: spacing['3xl'] }} aria-label="Import review">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.lg, flexWrap: 'wrap', marginBottom: spacing.lg }}>
        <div>
          <h2 style={{ ...typography.h2, color: colors.text, margin: 0 }}>{review.batch.file_name}</h2>
          <p style={{ ...typography.bodySmall, color: colors.textSecondary, margin: `${spacing.xs} 0 0` }}>{review.batch.report_type === 'attendance' ? 'Attendance' : 'Subscriptions'} · {review.batch.row_count} rows · Uploaded {dateLabel(review.batch.created_at)}</p>
        </div>
        <div style={{ display: 'grid', gap: spacing.sm, justifyItems: 'end' }}>
          {pendingCreates > 0 && <Checkbox checked={approveNewEnrollments} onChange={event => setApproveNewEnrollments(event.target.checked)} label={`Include ${pendingCreates} new record${pendingCreates === 1 ? '' : 's'}`} />}
          <Button onClick={() => void approve()} disabled={approving || review.batch.status === 'committing'}>{approving ? 'Approving…' : 'Approve changes'}</Button>
        </div>
      </div>
      <SurfacePanel padding="0">
        <ResponsiveDataTable rows={review.rows} columns={reviewColumns} getRowKey={row => row.id} ariaLabel="Import rows" emptyContent="No rows in this import." minDesktopWidth={0} stickyHeaderOffset={0} />
      </SurfacePanel>
    </section>}
  </PageContainer>
}


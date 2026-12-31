'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BarChart3, Download } from 'lucide-react'
import {
  Badge,
  Button,
  DenseSectionPanel,
  EmptyState,
  Notice,
  ResponsiveDataTable,
  Select,
  SlidePanel,
  SlidePanelHeader,
  type DataTableColumn,
  type DataTableSort,
} from '@/components/ui'
import { LoadingSkeleton, SkeletonBlock } from '@/components/ui/LoadingSkeleton'
import { TableResultCount, TableSearchControl } from '@/components/ui/TableWorkspaceControls'
import { getActiveTenantId } from '@/lib/tenant'
import { colors, spacing, typography } from '@/lib/tokens'
import {
  REPORT_PERIOD_OPTIONS,
  type ReportPeriodPreset,
  type ResolvedReportPeriod,
} from '@/lib/reporting-contract'
import type { ProgramMarginRow } from '@/lib/reporting-margin'
import styles from './PaymentsReportView.module.css'

type MarginSortKey = 'programName' | 'projectedTuition' | 'directCost' | 'contribution'

type MarginApiPayload = {
  unavailable?: boolean
  error?: string
  forecastWindow?: ResolvedReportPeriod
  assumptions?: string[]
  summary?: {
    projectedTuitionCents: number
    directTeachingCostCents: number | null
    estimatedContributionCents: number | null
    contributionPercent: number | null
    allCostsVerified: boolean
    missingCostLessonCount: number
  }
  rows?: ProgramMarginRow[]
  incompleteData?: string[]
}

type ProgramContributionSectionProps = {
  periodPreset: ReportPeriodPreset
  customFrom: string
  customTo: string
  onPeriodPresetChange: (next: ReportPeriodPreset) => void
  onSwitchToTuition: () => void
  onOpenCustomDates: () => void
  viewSwitcher?: ReactNode
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

function formatMoney(cents: number | null): string {
  if (cents === null || !Number.isFinite(cents)) return 'Unavailable'
  return usd.format(cents / 100)
}

export function ProgramContributionSection({
  periodPreset,
  customFrom,
  customTo,
  onPeriodPresetChange,
  onSwitchToTuition,
  onOpenCustomDates,
  viewSwitcher,
}: ProgramContributionSectionProps) {
  const [loading, setLoading] = useState(true)
  const [payload, setPayload] = useState<MarginApiPayload | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [sort, setSort] = useState<DataTableSort<MarginSortKey>>({
    key: 'projectedTuition',
    direction: 'desc',
  })
  const [selectedRow, setSelectedRow] = useState<ProgramMarginRow | null>(null)

  const buildQueryParams = useCallback((extra?: Record<string, string>) => {
    const tenantId = getActiveTenantId()
    const params = new URLSearchParams({
      tenant: tenantId,
      period: periodPreset,
    })
    if (periodPreset === 'custom' && customFrom && customTo) {
      params.set('from', customFrom)
      params.set('to', customTo)
    }
    if (extra) {
      for (const [k, v] of Object.entries(extra)) params.set(k, v)
    }
    return params
  }, [periodPreset, customFrom, customTo])

  useEffect(() => {
    if (periodPreset === 'custom' && (!customFrom || !customTo || customFrom > customTo)) return
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setErrorMessage(null)

    const params = buildQueryParams()
    void fetch(`/api/reporting/margin?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async response => {
        const data = await response.json().catch(() => ({})) as MarginApiPayload
        if (cancelled) return
        if (!response.ok) {
          setPayload(null)
          setErrorMessage(data.error || 'Could not load program contribution estimate.')
          return
        }
        setPayload(data)
      })
      .catch(err => {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return
        setPayload(null)
        setErrorMessage('Could not load program contribution estimate.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [buildQueryParams, periodPreset, customFrom, customTo])

  const handleExportCsv = async () => {
    setExportError(null)
    setExporting(true)
    try {
      const params = buildQueryParams({ format: 'csv' })
      const response = await fetch(`/api/reporting/margin?${params.toString()}`, { cache: 'no-store' })
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string }
        setExportError(body.error || 'Could not export CSV.')
        return
      }
      const csv = await response.text()
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `odeon-program-contribution-${payload?.forecastWindow?.today || 'report'}.csv`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch {
      setExportError('Could not export CSV.')
    } finally {
      setExporting(false)
    }
  }

  const rows = useMemo(() => {
    const base = payload?.rows ?? []
    const q = appliedSearch.trim().toLowerCase()
    const filtered = q
      ? base.filter(row => row.programName.toLowerCase().includes(q))
      : base
    const dir = sort.direction === 'asc' ? 1 : -1
    return [...filtered].sort((a, b) => {
      if (sort.key === 'programName') {
        return a.programName.localeCompare(b.programName) * dir
      }
      if (sort.key === 'directCost') {
        return ((a.directTeachingCostCents ?? -1) - (b.directTeachingCostCents ?? -1)) * dir
      }
      if (sort.key === 'contribution') {
        return ((a.estimatedContributionCents ?? -Infinity) - (b.estimatedContributionCents ?? -Infinity)) * dir
      }
      return (a.projectedTuitionCents - b.projectedTuitionCents) * dir
    })
  }, [payload?.rows, appliedSearch, sort])

  const columns: DataTableColumn<ProgramMarginRow, MarginSortKey>[] = [
    {
      id: 'programName',
      header: 'Program',
      width: 'minmax(180px, 1.4fr)',
      sortable: true,
      sortKey: 'programName',
      render: row => <span style={{ fontWeight: typography.weightSemibold }}>{row.programName}</span>,
    },
    {
      id: 'activeSubscriptions',
      header: 'Subscriptions',
      width: '120px',
      align: 'right',
      render: row => <span className={styles.tabular}>{row.activeSubscriptionCount}</span>,
    },
    {
      id: 'scheduledLessons',
      header: 'Lessons',
      width: '100px',
      align: 'right',
      render: row => <span className={styles.tabular}>{row.scheduledLessonCount}</span>,
    },
    {
      id: 'projectedTuition',
      header: 'Projected tuition',
      width: '145px',
      align: 'right',
      sortable: true,
      sortKey: 'projectedTuition',
      render: row => <span className={styles.tabular}>{formatMoney(row.projectedTuitionCents)}</span>,
    },
    {
      id: 'directCost',
      header: 'Direct teaching cost',
      width: '155px',
      align: 'right',
      sortable: true,
      sortKey: 'directCost',
      render: row => (
        <span className={styles.tabular} style={{ color: row.directTeachingCostCents === null ? colors.textSecondary : colors.text }}>
          {formatMoney(row.directTeachingCostCents)}
        </span>
      ),
    },
    {
      id: 'contribution',
      header: 'Estimated contribution',
      width: '165px',
      align: 'right',
      sortable: true,
      sortKey: 'contribution',
      render: row => (
        <span
          className={styles.tabular}
          style={{
            fontWeight: typography.weightMedium,
            color: row.estimatedContributionCents === null
              ? colors.textSecondary
              : row.estimatedContributionCents < 0
                ? colors.error
                : colors.text,
          }}
        >
          {formatMoney(row.estimatedContributionCents)}
        </span>
      ),
    },
    {
      id: 'contributionPercent',
      header: 'Share',
      width: '90px',
      align: 'right',
      render: row => (
        <span className={styles.tabular} style={{ color: colors.textSecondary }}>
          {row.contributionPercent !== null ? `${row.contributionPercent}%` : '—'}
        </span>
      ),
    },
    {
      id: 'status',
      header: 'Cost status',
      width: '130px',
      render: row => row.marginDefinitive
        ? <Badge size="sm" variant="success">Verified</Badge>
        : <Badge size="sm" variant="warning">Incomplete cost</Badge>,
    },
  ]

  const summary = payload?.summary
  const unavailable = payload?.unavailable === true

  const toolbarControls = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
        <TableSearchControl
          label="Search programs"
          placeholder="Search programs"
          value={searchInput}
          onChange={setSearchInput}
          onSearch={() => setAppliedSearch(searchInput.trim())}
          onClear={() => {
            setSearchInput('')
            setAppliedSearch('')
          }}
        />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
        {viewSwitcher ?? (
          <Select
            controlSize="toolbar"
            aria-label="View"
            fullWidth={false}
            value="contribution"
            onChange={event => {
              if (event.target.value === 'tuition') onSwitchToTuition()
            }}
          >
            <option value="tuition">Recurring tuition</option>
            <option value="contribution">Estimated contribution</option>
          </Select>
        )}
        <Select
          controlSize="toolbar"
          aria-label="Forecast window"
          fullWidth={false}
          value={periodPreset}
          onChange={event => {
            const next = event.target.value as ReportPeriodPreset
            onPeriodPresetChange(next)
            if (next === 'custom' && (!customFrom || !customTo)) {
              onOpenCustomDates()
            }
          }}
        >
          {REPORT_PERIOD_OPTIONS.map(option => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </Select>
        <Button
          type="button"
          variant="secondary"
          size="toolbar"
          disabled={exporting || loading || Boolean(errorMessage) || unavailable}
          onClick={() => { void handleExportCsv() }}
        >
          <Download size={14} aria-hidden="true" />
          <span>{exporting ? 'Exporting…' : 'Export CSV'}</span>
        </Button>
      </div>
    </div>
  )

  if (loading && !payload) {
    return (
      <LoadingSkeleton label="Loading estimated contribution">
        <div style={{ display: 'grid', gap: spacing.lg }}>
          <DenseSectionPanel>
            <div className={styles.kpiGrid}>
              {[0, 1, 2].map(idx => (
                <div key={idx} style={{ display: 'grid', gap: spacing.sm }}>
                  <SkeletonBlock width="45%" height={12} />
                  <SkeletonBlock width="65%" height={26} />
                </div>
              ))}
            </div>
          </DenseSectionPanel>
          <DenseSectionPanel>
            <div style={{ display: 'grid', gap: spacing.md }}>
              {[0, 1, 2, 3].map(idx => (
                <SkeletonBlock key={idx} width="100%" height={34} />
              ))}
            </div>
          </DenseSectionPanel>
        </div>
      </LoadingSkeleton>
    )
  }

  return (
    <div style={{ display: 'grid', gap: spacing.xl, minWidth: 0 }}>
      {exportError && <Notice variant="error">{exportError}</Notice>}

      {errorMessage ? (
        <>
          {toolbarControls}
          <Notice variant="error">{errorMessage}</Notice>
        </>
      ) : unavailable ? (
        <>
          {toolbarControls}
          <DenseSectionPanel>
            <EmptyState
              icon={<BarChart3 />}
              title="Program contribution unavailable"
              description="Connect recurring tuition and teaching pay rates to estimate program contribution."
            />
          </DenseSectionPanel>
        </>
      ) : (
        <>
          <DenseSectionPanel>
            <div className={styles.kpiGrid}>
              <div className={styles.kpiButton}>
                <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Projected tuition</div>
                <div className={styles.kpiValue}>{formatMoney(summary?.projectedTuitionCents ?? 0)}</div>
              </div>
              <div className={styles.kpiButton}>
                <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Direct teaching cost</div>
                <div className={styles.kpiValue}>{formatMoney(summary?.directTeachingCostCents ?? null)}</div>
              </div>
              <div className={styles.kpiButton}>
                <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Estimated contribution</div>
                <div className={styles.kpiValue}>{formatMoney(summary?.estimatedContributionCents ?? null)}</div>
                {summary?.contributionPercent !== null && summary?.contributionPercent !== undefined && (
                  <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary, marginTop: spacing.xs }}>
                    {summary.contributionPercent}% of projected tuition
                  </div>
                )}
              </div>
            </div>
          </DenseSectionPanel>

          {payload?.incompleteData && payload.incompleteData.length > 0 && (
            <Notice variant="warning">
              {payload.incompleteData.join(' · ')}
            </Notice>
          )}

          <div style={{ display: 'grid', gap: spacing.sm, minWidth: 0 }}>
            {toolbarControls}
            <TableResultCount>
              {rows.length} {rows.length === 1 ? 'program' : 'programs'}
              {payload?.forecastWindow ? ` · ${payload.forecastWindow.from} to ${payload.forecastWindow.to}` : ''}
            </TableResultCount>
            <ResponsiveDataTable<ProgramMarginRow, MarginSortKey>
              ariaLabel="Program estimated contribution"
              rows={rows}
              columns={columns}
              getRowKey={row => row.programName}
              loading={loading}
              sort={sort}
              onSortChange={setSort}
              onRowClick={row => setSelectedRow(row)}
              activeRowKey={selectedRow?.programName}
              emptyContent="No programs in this forecast window"
            />
          </div>
        </>
      )}

      <SlidePanel
        isOpen={Boolean(selectedRow)}
        onClose={() => setSelectedRow(null)}
        width="min(480px, 100vw)"
        ariaLabel={selectedRow ? `${selectedRow.programName} contribution` : 'Program details'}
      >
        {selectedRow && (
          <>
            <SlidePanelHeader title={selectedRow.programName} onClose={() => setSelectedRow(null)} />
            <div className={styles.drawerBody}>
              <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                <Badge size="sm" variant={selectedRow.marginDefinitive ? 'success' : 'warning'}>
                  {selectedRow.marginDefinitive ? 'Verified cost' : 'Incomplete cost'}
                </Badge>
                {payload?.forecastWindow && (
                  <span style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                    {payload.forecastWindow.from} to {payload.forecastWindow.to}
                  </span>
                )}
              </div>

              <div className={styles.detailSection}>
                <div style={{ display: 'grid', gap: spacing.sm }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: colors.textSecondary }}>Projected tuition</span>
                    <span className={styles.tabular}>{formatMoney(selectedRow.projectedTuitionCents)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: colors.textSecondary }}>Direct teaching cost</span>
                    <span className={styles.tabular}>{formatMoney(selectedRow.directTeachingCostCents)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: typography.weightSemibold }}>
                    <span>Estimated contribution</span>
                    <span className={styles.tabular}>{formatMoney(selectedRow.estimatedContributionCents)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: colors.textSecondary }}>Active subscriptions</span>
                    <span className={styles.tabular}>{selectedRow.activeSubscriptionCount}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: colors.textSecondary }}>Scheduled lessons</span>
                    <span className={styles.tabular}>{selectedRow.scheduledLessonCount}</span>
                  </div>
                  {selectedRow.missingCostLessonCount > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: colors.error }}>
                      <span>Lessons missing pay rate</span>
                      <span className={styles.tabular}>{selectedRow.missingCostLessonCount}</span>
                    </div>
                  )}
                </div>
              </div>

              {payload?.assumptions && payload.assumptions.length > 0 && (
                <div className={styles.detailSection}>
                  <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Forecast basis</div>
                  <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: spacing.xs, fontSize: typography.sizeSm, color: colors.textSecondary }}>
                    {payload.assumptions.map(note => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </>
        )}
      </SlidePanel>
    </div>
  )
}

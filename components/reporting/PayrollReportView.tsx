'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Clock } from 'lucide-react'
import {
  DenseSectionPanel,
  EmptyState,
  Notice,
  PageContainer,
  PageHeader,
  Select,
  SlidePanel,
  SlidePanelHeader,
  type DataTableColumn,
  type DataTableSort,
} from '@/components/ui'
import { LoadingSkeleton, SkeletonBlock } from '@/components/ui/LoadingSkeleton'
import { RichDataTable } from '@/components/ui/RichDataTable'
import { useTablePreferences } from '@/components/ui/TableDisplayControls'
import { TablePagination } from '@/components/ui/TablePagination'
import { TablePersonName } from '@/components/ui/TablePersonName'
import { TableResultCount, TableSearchControl } from '@/components/ui/TableWorkspaceControls'
import { loadAccountContext } from '@/lib/account-context-client'
import { getActiveTenantId } from '@/lib/tenant'
import { colors, spacing, typography } from '@/lib/tokens'
import {
  REPORT_PAGE_SIZES,
  REPORT_PERIOD_OPTIONS,
  type ReportPeriodPreset,
  type ResolvedReportPeriod,
} from '@/lib/reporting-contract'
import {
  formatKpiValue,
  normalizeCustomKpiCards,
  reportKpiStorageKey,
  type CustomKpiCardConfig,
  type ResolvedKpiCard,
} from '@/lib/reporting-kpi-cards'
import {
  PAYROLL_DEFAULT_KPI_CARDS,
  PAYROLL_KPI_CATALOG,
  PAYROLL_KPI_PRESETS,
  type PayrollReportSummary,
  type PayrollSortKey,
  type PayrollTeacherRow,
} from '@/lib/reporting-payroll'
import { REPORTING_PAYROLL_TABLE_SCHEMA } from '@/lib/reporting-payroll-preferences'
import { AskReportingDrawer } from './AskReportingDrawer'
import { ReportKpiStrip } from './ReportKpiStrip'
import styles from './PaymentsReportView.module.css'

type PayrollApiPayload = {
  unavailable?: boolean
  error?: string
  period?: ResolvedReportPeriod
  summary?: PayrollReportSummary
  kpiValues?: Record<string, number | null>
  incompleteData?: string[]
  pagination?: {
    page: number
    pageSize: number
    totalRows: number
    totalPages: number
  }
  rows?: PayrollTeacherRow[]
}

const REPORT_ID = 'payroll'

function formatDateOnly(isoDay: string): string {
  const parsed = new Date(`${isoDay}T12:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return isoDay
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

export default function PayrollReportView() {
  const preferenceState = useTablePreferences(REPORTING_PAYROLL_TABLE_SCHEMA)
  const { preferences, updatePreferences } = preferenceState

  const [periodPreset, setPeriodPreset] = useState<ReportPeriodPreset>('last-30-days')
  const [onlyCovers, setOnlyCovers] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(1)

  const [kpiConfigs, setKpiConfigs] = useState<CustomKpiCardConfig[]>(PAYROLL_DEFAULT_KPI_CARDS)
  const [kpiStorageKey, setKpiStorageKey] = useState<string | null>(null)
  const [selectedTeacher, setSelectedTeacher] = useState<PayrollTeacherRow | null>(null)
  const [loading, setLoading] = useState(true)
  const [payload, setPayload] = useState<PayrollApiPayload | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const pageSize = preferences.pageSize ?? 50
  const sortKey = (preferences.sort?.key as PayrollSortKey) || 'totalMinutes'
  const sortDir = preferences.sort?.direction || 'desc'
  const sort: DataTableSort<PayrollSortKey> = { key: sortKey, direction: sortDir }
  const kpiParamString = useMemo(() => JSON.stringify(kpiConfigs), [kpiConfigs])

  useEffect(() => {
    let cancelled = false
    const tenantId = getActiveTenantId()
    void loadAccountContext(tenantId)
      .then(account => {
        if (cancelled || getActiveTenantId() !== tenantId) return
        const key = `${reportKpiStorageKey(tenantId, account.membershipId, REPORT_ID)}:v2`
        setKpiStorageKey(key)
        try {
          const raw = window.localStorage.getItem(key)
          if (raw) setKpiConfigs(normalizeCustomKpiCards(JSON.parse(raw), PAYROLL_KPI_CATALOG, PAYROLL_DEFAULT_KPI_CARDS))
        } catch { /* Ignore malformed storage. */ }
      })
      .catch(() => { /* Session fallback. */ })
    return () => { cancelled = true }
  }, [])

  const buildQueryParams = useCallback((extra?: Record<string, string>) => {
    const tenantId = getActiveTenantId()
    const params = new URLSearchParams({
      tenant: tenantId,
      period: periodPreset,
      page: String(page),
      pageSize: String(pageSize),
      sortBy: sortKey,
      sortDir,
      kpis: kpiParamString,
    })
    if (onlyCovers) params.set('onlyCovers', 'true')
    if (appliedSearch) params.set('search', appliedSearch)
    if (extra) {
      for (const [k, v] of Object.entries(extra)) params.set(k, v)
    }
    return params
  }, [periodPreset, onlyCovers, appliedSearch, page, pageSize, sortKey, sortDir, kpiParamString])

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setErrorMessage(null)

    const params = buildQueryParams()
    void fetch(`/api/reporting/payroll?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async response => {
        const data = await response.json() as PayrollApiPayload
        if (cancelled) return
        if (!response.ok) {
          setPayload(null)
          setErrorMessage(data.error || 'Could not load payroll report.')
          return
        }
        setPayload(data)
      })
      .catch(err => {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return
        setPayload(null)
        setErrorMessage('Could not load payroll report.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [buildQueryParams])

  const rows = useMemo(() => payload?.rows ?? [], [payload?.rows])
  const summary = payload?.summary
  const kpiValues = payload?.kpiValues

  const handleSaveKpis = (next: CustomKpiCardConfig[]) => {
    const normalized = normalizeCustomKpiCards(next, PAYROLL_KPI_CATALOG, PAYROLL_DEFAULT_KPI_CARDS)
    setKpiConfigs(normalized)
    if (kpiStorageKey) {
      try { window.localStorage.setItem(kpiStorageKey, JSON.stringify(normalized)) } catch { /* Session fallback. */ }
    }
  }

  const handleExportCsv = async (mode: 'summary' | 'detail') => {
    setExportError(null)
    setExporting(true)
    try {
      const params = buildQueryParams({ format: 'csv', export: mode })
      const response = await fetch(`/api/reporting/payroll?${params.toString()}`, { cache: 'no-store' })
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
      anchor.download = `odeon-payroll-${mode}-${payload?.period?.today || 'report'}.csv`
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

  const resolvedKpiCards: ResolvedKpiCard[] = useMemo(() => {
    return kpiConfigs.map(cfg => {
      const def = PAYROLL_KPI_CATALOG.find(m => m.id === cfg.metricId)
      const rawVal = kpiValues ? (kpiValues[cfg.id] ?? null) : null
      const isHoursMetric = cfg.metricId === 'totalHours'
        || cfg.metricId === 'confirmedHours'
        || cfg.metricId === 'adminHours'
      const displayValue = isHoursMetric && rawVal !== null
        ? `${rawVal}h`
        : formatKpiValue(rawVal, def?.format ?? 'count')
      let subtext: string | null = null
      if (cfg.metricId === 'confirmedHours' && summary) {
        subtext = `${summary.confirmedLessonCount} ${summary.confirmedLessonCount === 1 ? 'lesson' : 'lessons'}`
      } else if (cfg.metricId === 'adminHours' && summary) {
        subtext = `${summary.adminShiftCount} ${summary.adminShiftCount === 1 ? 'shift' : 'shifts'}`
      }
      return {
        id: cfg.id,
        metricId: cfg.metricId,
        label: cfg.label,
        displayValue,
        subtext,
        emphasis: def?.emphasis,
        onClick: cfg.metricId === 'coveredLessons'
          ? () => { setOnlyCovers(v => !v); setPage(1) }
          : undefined,
        active: cfg.metricId === 'coveredLessons' && onlyCovers,
      }
    })
  }, [kpiConfigs, kpiValues, summary, onlyCovers])

  const columns: DataTableColumn<PayrollTeacherRow, PayrollSortKey>[] = [
    {
      id: 'teacher',
      header: 'Staff',
      width: 'minmax(180px, 1.4fr)',
      sortable: true,
      sortKey: 'teacherName',
      render: row => <TablePersonName>{row.teacherName}</TablePersonName>,
    },
    {
      id: 'confirmedHours',
      header: 'Teaching hours',
      width: '135px',
      align: 'right',
      sortable: true,
      sortKey: 'confirmedMinutes',
      render: row => (
        <span className={styles.tabular} style={{ color: row.confirmedMinutes > 0 ? colors.text : colors.textSecondary }}>
          {row.confirmedMinutes > 0 ? `${row.confirmedHours}h` : '—'}
        </span>
      ),
    },
    {
      id: 'adminHours',
      header: 'Admin hours',
      width: '125px',
      align: 'right',
      sortable: true,
      sortKey: 'adminMinutes',
      render: row => (
        <span className={styles.tabular} style={{ color: row.adminMinutes > 0 ? colors.text : colors.textSecondary }}>
          {row.adminMinutes > 0 ? `${row.adminHours}h` : '—'}
        </span>
      ),
    },
    {
      id: 'totalHours',
      header: 'Total hours',
      width: '125px',
      align: 'right',
      sortable: true,
      sortKey: 'totalMinutes',
      render: row => (
        <span className={styles.tabular} style={{ fontWeight: typography.weightSemibold }}>
          {row.totalHours}h
        </span>
      ),
    },
    {
      id: 'confirmedLessons',
      header: 'Lessons',
      width: '100px',
      align: 'right',
      render: row => (
        <span className={styles.tabular} style={{ color: row.confirmedLessonCount > 0 ? colors.text : colors.textSecondary }}>
          {row.confirmedLessonCount > 0 ? row.confirmedLessonCount : '—'}
        </span>
      ),
    },
    {
      id: 'adminShifts',
      header: 'Admin shifts',
      width: '115px',
      align: 'right',
      render: row => (
        <span className={styles.tabular} style={{ color: row.adminShiftCount > 0 ? colors.text : colors.textSecondary }}>
          {row.adminShiftCount > 0 ? row.adminShiftCount : '—'}
        </span>
      ),
    },
    {
      id: 'coveredLessons',
      header: 'Covered',
      width: '100px',
      align: 'right',
      render: row => (
        <span className={styles.tabular} style={{ color: row.coveredLessonCount > 0 ? colors.text : colors.textSecondary }}>
          {row.coveredLessonCount > 0 ? row.coveredLessonCount : '—'}
        </span>
      ),
    },
  ]

  const pagination = payload?.pagination
  const unavailable = payload?.unavailable === true

  return (
    <PageContainer>
      <PageHeader
        breadcrumbs={[{ label: 'Reporting', href: '/dashboard/reporting/payments' }]}
        title="Staff hours"
        right={<AskReportingDrawer report="payroll" params={buildQueryParams()} />}
      />

      {exportError && (
        <div style={{ marginBottom: spacing.lg }}>
          <Notice variant="error">{exportError}</Notice>
        </div>
      )}

      {loading && !payload ? (
        <LoadingSkeleton label="Loading staff hours">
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
          </div>
        </LoadingSkeleton>
      ) : errorMessage ? (
        <Notice variant="error">{errorMessage}</Notice>
      ) : unavailable ? (
        <DenseSectionPanel>
          <EmptyState
            icon={<Clock />}
            title="Staff hours is unavailable"
            description="Teaching and admin schedules for this school are currently under review."
          />
        </DenseSectionPanel>
      ) : (
        <div style={{ display: 'grid', gap: spacing.xl, minWidth: 0 }}>
          <ReportKpiStrip
            cards={resolvedKpiCards}
            configs={kpiConfigs}
            defaults={PAYROLL_DEFAULT_KPI_CARDS}
            presets={PAYROLL_KPI_PRESETS}
            onSaveConfigs={handleSaveKpis}
          />

          <div style={{ minWidth: 0 }}>
            <RichDataTable<PayrollTeacherRow, PayrollSortKey>
              ariaLabel="Staff hours"
              preferenceSchema={REPORTING_PAYROLL_TABLE_SCHEMA}
              preferenceState={preferenceState}
              rows={rows}
              columns={columns}
              getRowKey={row => row.teacherId}
              loading={loading}
              sort={sort}
              onSortChange={nextSort => {
                updatePreferences({ ...preferences, sort: nextSort })
                setPage(1)
              }}
              onRowClick={row => setSelectedTeacher(row)}
              activeRowKey={selectedTeacher?.teacherId}
              emptyContent="No teaching or admin hours in this period"
              search={(
                <TableSearchControl
                  label="Search staff hours"
                  placeholder="Search staff, programs, or admin duties"
                  value={searchInput}
                  onChange={setSearchInput}
                  onSearch={() => { setAppliedSearch(searchInput.trim()); setPage(1) }}
                  onClear={() => { setSearchInput(''); setAppliedSearch(''); setPage(1) }}
                />
              )}
              displayToolbar={(
                <Select
                  controlSize="toolbar"
                  aria-label="Date range"
                  fullWidth={false}
                  value={periodPreset}
                  onChange={event => { setPeriodPreset(event.target.value as ReportPeriodPreset); setPage(1) }}
                >
                  {REPORT_PERIOD_OPTIONS.filter(o => o.value !== 'custom').map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </Select>
              )}
              preferenceActions={[
                {
                  id: 'export-summary-csv',
                  label: exporting ? 'Exporting…' : 'Export summary CSV',
                  disabled: exporting,
                  onClick: () => { void handleExportCsv('summary') },
                },
                {
                  id: 'export-detail-csv',
                  label: exporting ? 'Exporting…' : 'Export detailed CSV',
                  disabled: exporting,
                  onClick: () => { void handleExportCsv('detail') },
                },
              ]}
              beforeTable={(
                <div style={{ marginBottom: spacing.sm }}>
                  <TableResultCount>
                    {pagination?.totalRows ?? rows.length}{' '}
                    {(pagination?.totalRows ?? rows.length) === 1 ? 'staff member' : 'staff members'}
                  </TableResultCount>
                </div>
              )}
            />

            {pagination && pagination.totalRows > 0 && (
              <TablePagination
                ariaLabel="Staff hours pagination"
                page={pagination.page}
                pageCount={pagination.totalPages}
                onPageChange={nextPage => setPage(nextPage)}
                pageSize={pageSize}
                pageSizeOptions={[...REPORT_PAGE_SIZES]}
                itemLabel="staff members"
                onPageSizeChange={nextSize => {
                  updatePreferences({ ...preferences, pageSize: nextSize })
                  setPage(1)
                }}
              />
            )}
          </div>
        </div>
      )}

      <SlidePanel
        isOpen={Boolean(selectedTeacher)}
        onClose={() => setSelectedTeacher(null)}
        width="min(520px, 100vw)"
        ariaLabel={selectedTeacher ? selectedTeacher.teacherName : 'Staff hours'}
      >
        {selectedTeacher && (
          <>
            <SlidePanelHeader title={selectedTeacher.teacherName} onClose={() => setSelectedTeacher(null)} />
            <div className={styles.drawerBody}>
              <DenseSectionPanel title="Hours summary" headingLevel="h3">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: spacing.md }}>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Teaching</div>
                    <div className={styles.tabular} style={{ fontWeight: typography.weightSemibold }}>
                      {selectedTeacher.confirmedHours}h
                    </div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Admin</div>
                    <div className={styles.tabular} style={{ fontWeight: typography.weightSemibold }}>
                      {selectedTeacher.adminHours}h
                    </div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Total</div>
                    <div className={styles.tabular} style={{ fontWeight: typography.weightSemibold }}>
                      {selectedTeacher.totalHours}h
                    </div>
                  </div>
                </div>
              </DenseSectionPanel>

              {selectedTeacher.occurrences.length > 0 && (
                <DenseSectionPanel title="Lessons taught" headingLevel="h3">
                  <div>
                    {selectedTeacher.occurrences.map(occ => (
                      <div key={occ.occurrenceId} className={styles.listRow}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: typography.weightSemibold }}>
                            {occ.programName}
                            {occ.rosterSize > 1
                              ? ` · ${occ.rosterSize} students`
                              : occ.studentName
                                ? ` · ${occ.studentName}`
                                : ''}
                          </div>
                          <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                            {formatDateOnly(occ.lessonDate)}
                            {occ.isCover ? ` · Cover for ${occ.assignedTeacherName || 'assigned teacher'}` : ''}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <span className={styles.tabular} style={{ fontWeight: typography.weightMedium }}>
                            {occ.durationMinutes} min
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </DenseSectionPanel>
              )}

              {selectedTeacher.adminShifts.length > 0 && (
                <DenseSectionPanel title="Admin shifts" headingLevel="h3">
                  <div>
                    {selectedTeacher.adminShifts.map(shift => (
                      <div key={shift.occurrenceId} className={styles.listRow}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: typography.weightSemibold }}>{shift.responsibilityName}</div>
                          <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                            {formatDateOnly(shift.shiftDate)}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <span className={styles.tabular} style={{ fontWeight: typography.weightMedium }}>
                            {shift.durationMinutes} min
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </DenseSectionPanel>
              )}
            </div>
          </>
        )}
      </SlidePanel>
    </PageContainer>
  )
}

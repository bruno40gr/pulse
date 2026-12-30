'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, ChevronDown, Repeat, Trash2 } from 'lucide-react'
import {
  Badge,
  Button,
  DenseSectionPanel,
  EmptyState,
  FieldGrid,
  Input,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Notice,
  PageContainer,
  PageHeader,
  Select,
  SlidePanel,
  SlidePanelHeader,
  type DataTableColumn,
  type DataTableSort,
} from '@/components/ui'
import { ButtonBase } from '@/components/ui/ButtonBase'
import { ContactProfileLink } from '@/components/ui/ContactProfileLink'
import { LoadingSkeleton, SkeletonBlock } from '@/components/ui/LoadingSkeleton'
import { RichDataTable } from '@/components/ui/RichDataTable'
import { useTablePreferences } from '@/components/ui/TableDisplayControls'
import { TablePagination } from '@/components/ui/TablePagination'
import { TablePersonName } from '@/components/ui/TablePersonName'
import { TableFiltersButton, TableResultCount, TableSearchControl } from '@/components/ui/TableWorkspaceControls'
import { loadAccountContext } from '@/lib/account-context-client'
import { getActiveTenantId } from '@/lib/tenant'
import { colors, spacing, typography } from '@/lib/tokens'
import {
  normalizeSavedReportViews,
  REPORT_PAGE_SIZES,
  REPORT_PERIOD_OPTIONS,
  savedReportViewsStorageKey,
  type ReportPeriodPreset,
  type ReportPeriodSpec,
  type ResolvedReportPeriod,
  type SavedReportView,
} from '@/lib/reporting-contract'
import {
  formatKpiValue,
  normalizeCustomKpiCards,
  reportKpiStorageKey,
  type CustomKpiCardConfig,
  type KpiFilterFieldOption,
  type ResolvedKpiCard,
} from '@/lib/reporting-kpi-cards'
import {
  TUITION_DEFAULT_KPI_CARDS,
  TUITION_KPI_CATALOG,
  type SubscriptionMovement,
  type TuitionReportRow,
  type TuitionReportSummary,
  type TuitionSortKey,
} from '@/lib/reporting-tuition'
import { REPORTING_TUITION_TABLE_SCHEMA } from '@/lib/reporting-tuition-preferences'
import { AskReportingDrawer } from './AskReportingDrawer'
import { ProgramContributionSection } from './ProgramContributionSection'
import { ReportKpiStrip } from './ReportKpiStrip'
import styles from './PaymentsReportView.module.css'

type SavedTuitionFilters = {
  movement: SubscriptionMovement | ''
  instrument: string
  program: string
  instructor: string
  search: string
}

type TuitionApiPayload = {
  unavailable?: boolean
  error?: string
  period?: ResolvedReportPeriod
  summary?: TuitionReportSummary
  kpiValues?: Record<string, number | null>
  incompleteData?: string[]
  availableInstruments?: string[]
  availablePrograms?: string[]
  availableInstructors?: string[]
  pagination?: {
    page: number
    pageSize: number
    totalRows: number
    totalPages: number
  }
  rows?: TuitionReportRow[]
}

const REPORT_ID = 'tuition'
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

function formatMoney(cents: number | null): string {
  if (cents === null || !Number.isFinite(cents)) return 'Unavailable'
  return usd.format(cents / 100)
}

function formatDateOnly(isoDay: string | null): string {
  if (!isoDay) return '—'
  const parsed = new Date(`${isoDay}T12:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return isoDay
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

export default function TuitionReportView() {
  const preferenceState = useTablePreferences(REPORTING_TUITION_TABLE_SCHEMA)
  const { preferences, updatePreferences } = preferenceState

  const [tuitionViewMode, setTuitionViewMode] = useState<'tuition' | 'contribution'>('tuition')
  const [periodPreset, setPeriodPreset] = useState<ReportPeriodPreset>('this-month')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [movementFilter, setMovementFilter] = useState<SubscriptionMovement | ''>('')
  const [instrumentFilter, setInstrumentFilter] = useState('')
  const [programFilter, setProgramFilter] = useState('')
  const [instructorFilter, setInstructorFilter] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(1)

  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false)
  const [draftMovement, setDraftMovement] = useState<SubscriptionMovement | ''>('')
  const [draftInstrument, setDraftInstrument] = useState('')
  const [draftProgram, setDraftProgram] = useState('')
  const [draftInstructor, setDraftInstructor] = useState('')
  const [draftFrom, setDraftFrom] = useState('')
  const [draftTo, setDraftTo] = useState('')

  const [kpiConfigs, setKpiConfigs] = useState<CustomKpiCardConfig[]>(TUITION_DEFAULT_KPI_CARDS)
  const [kpiStorageKey, setKpiStorageKey] = useState<string | null>(null)

  const [savedViews, setSavedViews] = useState<SavedReportView<SavedTuitionFilters>[]>([])
  const [savedStorageKey, setSavedStorageKey] = useState<string | null>(null)
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null)
  const [savedMenuOpen, setSavedMenuOpen] = useState(false)
  const [saveModalOpen, setSaveModalOpen] = useState(false)
  const [saveViewName, setSaveViewName] = useState('')

  const [selectedRow, setSelectedRow] = useState<TuitionReportRow | null>(null)
  const [loading, setLoading] = useState(true)
  const [payload, setPayload] = useState<TuitionApiPayload | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const savedMenuRef = useRef<HTMLDivElement>(null)
  const pageSize = preferences.pageSize ?? 50
  const sortKey = (preferences.sort?.key as TuitionSortKey) || 'effectiveDate'
  const sortDir = preferences.sort?.direction || 'desc'
  const sort: DataTableSort<TuitionSortKey> = { key: sortKey, direction: sortDir }
  const kpiParamString = useMemo(() => JSON.stringify(kpiConfigs), [kpiConfigs])

  useEffect(() => {
    let cancelled = false
    const tenantId = getActiveTenantId()
    void loadAccountContext(tenantId)
      .then(account => {
        if (cancelled || getActiveTenantId() !== tenantId) return
        const viewKey = savedReportViewsStorageKey(tenantId, account.membershipId, REPORT_ID)
        const cardsKey = reportKpiStorageKey(tenantId, account.membershipId, REPORT_ID)
        setSavedStorageKey(viewKey)
        setKpiStorageKey(cardsKey)
        try {
          const rawViews = window.localStorage.getItem(viewKey)
          if (rawViews) {
            setSavedViews(normalizeSavedReportViews<SavedTuitionFilters>(
              JSON.parse(rawViews),
              REPORT_ID,
              REPORTING_TUITION_TABLE_SCHEMA.columnIds,
            ))
          }
          const rawKpis = window.localStorage.getItem(cardsKey)
          if (rawKpis) {
            setKpiConfigs(normalizeCustomKpiCards(JSON.parse(rawKpis), TUITION_KPI_CATALOG, TUITION_DEFAULT_KPI_CARDS))
          }
        } catch { /* Ignore malformed local storage. */ }
      })
      .catch(() => { /* Session-only fallback. */ })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!savedMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !savedMenuRef.current?.contains(event.target)) {
        setSavedMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSavedMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [savedMenuOpen])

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
    if (periodPreset === 'custom' && customFrom && customTo) {
      params.set('from', customFrom)
      params.set('to', customTo)
    }
    if (movementFilter) params.set('movement', movementFilter)
    if (instrumentFilter) params.set('instrument', instrumentFilter)
    if (programFilter) params.set('program', programFilter)
    if (instructorFilter) params.set('instructor', instructorFilter)
    if (appliedSearch) params.set('search', appliedSearch)
    if (extra) {
      for (const [k, v] of Object.entries(extra)) params.set(k, v)
    }
    return params
  }, [
    periodPreset,
    customFrom,
    customTo,
    movementFilter,
    instrumentFilter,
    programFilter,
    instructorFilter,
    appliedSearch,
    page,
    pageSize,
    sortKey,
    sortDir,
    kpiParamString,
  ])

  useEffect(() => {
    if (periodPreset === 'custom' && (!customFrom || !customTo || customFrom > customTo)) return
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setErrorMessage(null)

    const params = buildQueryParams()
    void fetch(`/api/reporting/tuition?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async response => {
        const data = await response.json() as TuitionApiPayload
        if (cancelled) return
        if (!response.ok) {
          setPayload(null)
          setErrorMessage(data.error || 'Could not load tuition report.')
          return
        }
        setPayload(data)
      })
      .catch(err => {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return
        setPayload(null)
        setErrorMessage('Could not load tuition report.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [buildQueryParams, periodPreset, customFrom, customTo])

  const appliedFilterCount =
    (movementFilter ? 1 : 0) +
    (instrumentFilter ? 1 : 0) +
    (programFilter ? 1 : 0) +
    (instructorFilter ? 1 : 0)

  const rows = useMemo(() => payload?.rows ?? [], [payload?.rows])

  const handleSaveKpis = (next: CustomKpiCardConfig[]) => {
    const normalized = normalizeCustomKpiCards(next, TUITION_KPI_CATALOG, TUITION_DEFAULT_KPI_CARDS)
    setKpiConfigs(normalized)
    if (kpiStorageKey) {
      try { window.localStorage.setItem(kpiStorageKey, JSON.stringify(normalized)) } catch { /* Session fallback. */ }
    }
  }

  const persistSavedViews = (next: SavedReportView<SavedTuitionFilters>[]) => {
    setSavedViews(next)
    if (savedStorageKey) {
      try { window.localStorage.setItem(savedStorageKey, JSON.stringify(next)) } catch { /* Session fallback. */ }
    }
  }

  const handleSaveView = () => {
    const trimmed = saveViewName.trim()
    if (!trimmed) return
    const periodSpec: ReportPeriodSpec = periodPreset === 'custom' && customFrom && customTo
      ? { preset: 'custom', from: customFrom, to: customTo }
      : { preset: periodPreset === 'custom' ? 'this-month' : periodPreset }
    const nextView: SavedReportView<SavedTuitionFilters> = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `view-${Date.now()}`,
      name: trimmed.slice(0, 80),
      reportId: REPORT_ID,
      period: periodSpec,
      filters: {
        movement: movementFilter,
        instrument: instrumentFilter,
        program: programFilter,
        instructor: instructorFilter,
        search: appliedSearch,
      },
      sort,
      columns: preferences.columns,
      updatedAt: new Date().toISOString(),
    }
    const nextList = [nextView, ...savedViews.filter(v => v.name.toLowerCase() !== trimmed.toLowerCase())].slice(0, 50)
    persistSavedViews(nextList)
    setActiveSavedId(nextView.id)
    setSaveViewName('')
    setSaveModalOpen(false)
  }

  const handleApplySavedView = (view: SavedReportView<SavedTuitionFilters>) => {
    if (view.period.preset === 'custom') {
      setPeriodPreset('custom')
      setCustomFrom(view.period.from)
      setCustomTo(view.period.to)
    } else {
      setPeriodPreset(view.period.preset)
      setCustomFrom('')
      setCustomTo('')
    }
    setMovementFilter(view.filters.movement || '')
    setInstrumentFilter(view.filters.instrument || '')
    setProgramFilter(view.filters.program || '')
    setInstructorFilter(view.filters.instructor || '')
    setSearchInput(view.filters.search || '')
    setAppliedSearch(view.filters.search || '')
    setPage(1)
    setActiveSavedId(view.id)
    setSavedMenuOpen(false)
  }

  const handleDeleteSavedView = (id: string) => {
    persistSavedViews(savedViews.filter(v => v.id !== id))
    if (activeSavedId === id) setActiveSavedId(null)
  }

  const handleExportCsv = async (mode: 'summary' | 'detail') => {
    setExportError(null)
    setExporting(true)
    try {
      const params = buildQueryParams({ format: 'csv', export: mode })
      const response = await fetch(`/api/reporting/tuition?${params.toString()}`, { cache: 'no-store' })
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
      anchor.download = `odeon-tuition-${mode}-${payload?.period?.today || 'report'}.csv`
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

  const summary = payload?.summary
  const kpiValues = payload?.kpiValues

  const filterFieldOptions: KpiFilterFieldOption[] = useMemo(() => [
    {
      key: 'instrument',
      label: 'Instrument',
      values: (payload?.availableInstruments ?? []).map(v => ({ value: v, label: v })),
    },
    {
      key: 'program',
      label: 'Program',
      values: (payload?.availablePrograms ?? []).map(v => ({ value: v, label: v })),
    },
    {
      key: 'instructor',
      label: 'Instructor',
      values: (payload?.availableInstructors ?? []).map(v => ({ value: v, label: v })),
    },
  ], [payload?.availableInstruments, payload?.availablePrograms, payload?.availableInstructors])

  const resolvedKpiCards: ResolvedKpiCard[] = useMemo(() => {
    return kpiConfigs.map(cfg => {
      const def = TUITION_KPI_CATALOG.find(m => m.id === cfg.metricId)
      const rawVal = kpiValues ? (kpiValues[cfg.id] ?? null) : null
      let subtext: string | null = null
      if (cfg.filterKey && cfg.filterValue) {
        subtext = cfg.filterValue
      } else if (cfg.metricId === 'activeStudents' && summary?.cohort) {
        subtext = summary.cohort.retentionPercent !== null
          ? `${summary.cohort.retentionPercent}% retained (${summary.cohort.retainedUniqueStudents}/${summary.cohort.openingUniqueStudents})`
          : `${summary.reconciliation.closingSubscriptions} subscriptions`
      } else if (cfg.metricId === 'monthlyRecurringTuition' && summary?.reconciliation) {
        subtext = `${summary.reconciliation.closingSubscriptions} active subscriptions`
      }
      return {
        id: cfg.id,
        metricId: cfg.metricId,
        label: cfg.label,
        displayValue: formatKpiValue(rawVal, def?.format ?? 'count'),
        subtext,
        emphasis: def?.emphasis,
        onClick: cfg.filterKey === 'instrument' && cfg.filterValue
          ? () => {
              setInstrumentFilter(curr => curr === cfg.filterValue ? '' : (cfg.filterValue ?? ''))
              setPage(1)
            }
          : cfg.metricId === 'starts'
            ? () => { setMovementFilter(curr => curr === 'started' ? '' : 'started'); setPage(1) }
            : cfg.metricId === 'cancellations'
              ? () => { setMovementFilter(curr => curr === 'ended' ? '' : 'ended'); setPage(1) }
              : cfg.metricId === 'pausedSubscriptions'
                ? () => { setMovementFilter(curr => curr === 'paused' ? '' : 'paused'); setPage(1) }
                : cfg.metricId === 'scheduledFuture'
                  ? () => { setMovementFilter(curr => curr === 'scheduled-future' ? '' : 'scheduled-future'); setPage(1) }
                  : undefined,
        active: (cfg.filterKey === 'instrument' && instrumentFilter === cfg.filterValue)
          || (cfg.metricId === 'starts' && movementFilter === 'started')
          || (cfg.metricId === 'cancellations' && movementFilter === 'ended')
          || (cfg.metricId === 'pausedSubscriptions' && movementFilter === 'paused')
          || (cfg.metricId === 'scheduledFuture' && movementFilter === 'scheduled-future'),
      }
    })
  }, [kpiConfigs, kpiValues, summary, instrumentFilter, movementFilter])

  const columns: DataTableColumn<TuitionReportRow, TuitionSortKey>[] = [
    {
      id: 'account',
      header: 'Account',
      width: 'minmax(200px, 1.4fr)',
      sortable: true,
      sortKey: 'holderName',
      render: row => (
        <div className={styles.accountStack}>
          <TablePersonName>{row.holderName}</TablePersonName>
          {row.coHolders.map(holder => (
            <div key={holder.id} className={styles.memberRow}>
              <TablePersonName>{holder.name}</TablePersonName>
              <Badge size="sm" variant="neutral">Account holder</Badge>
            </div>
          ))}
          {row.studentName !== row.holderName && (
            <div className={styles.memberRow}>
              <TablePersonName detail>{row.studentName}</TablePersonName>
            </div>
          )}
        </div>
      ),
    },
    {
      id: 'program',
      header: 'Program',
      width: 'minmax(160px, 1.2fr)',
      sortable: true,
      sortKey: 'program',
      render: row => (
        <div>
          <div>{row.programName}</div>
          {row.instrument && row.instrument !== row.programName && (
            <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>{row.instrument}</div>
          )}
        </div>
      ),
    },
    {
      id: 'instructor',
      header: 'Instructor',
      width: '140px',
      render: row => <span style={{ color: colors.textSecondary }}>{row.instructorName || '—'}</span>,
    },
    {
      id: 'movement',
      header: 'Change',
      width: '135px',
      render: row => <Badge size="sm" variant={row.movementTone}>{row.movementLabel}</Badge>,
    },
    {
      id: 'monthlyTuition',
      header: 'Monthly tuition',
      width: '135px',
      align: 'right',
      sortable: true,
      sortKey: 'monthlyTuition',
      render: row => (
        <span className={styles.tabular} style={{ fontWeight: typography.weightMedium }}>
          {formatMoney(row.closingMonthlyCents)}
        </span>
      ),
    },
    {
      id: 'effectiveDate',
      header: 'Effective date',
      width: '130px',
      sortable: true,
      sortKey: 'effectiveDate',
      render: row => <span className={styles.tabular}>{formatDateOnly(row.effectiveDate)}</span>,
    },
    {
      id: 'status',
      header: 'Upcoming',
      width: 'minmax(140px, 1fr)',
      render: row => (
        <span style={{ color: row.futureChangeLabel ? colors.text : colors.textMuted }}>
          {row.futureChangeLabel || '—'}
        </span>
      ),
    },
    {
      id: 'cadence',
      header: 'Cadence',
      width: '125px',
      render: row => <span style={{ color: colors.textSecondary }}>{row.cadence || '—'}</span>,
    },
  ]

  const activeSavedView = savedViews.find(v => v.id === activeSavedId)
  const pagination = payload?.pagination
  const unavailable = payload?.unavailable === true
  const rec = summary?.reconciliation

  return (
    <PageContainer>
      <PageHeader
        breadcrumbs={[{ label: 'Reporting', href: '/dashboard/reporting/payments' }]}
        title="Tuition"
        right={(
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>
            <AskReportingDrawer />
            <div ref={savedMenuRef} style={{ position: 'relative' }}>
              <Button
                type="button"
                variant="secondary"
                size="toolbar"
                aria-expanded={savedMenuOpen}
                onClick={() => setSavedMenuOpen(open => !open)}
              >
                <Bookmark size={15} aria-hidden="true" />
                <span>{activeSavedView ? activeSavedView.name : 'Saved views'}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </Button>
              {savedMenuOpen && (
                <div className={styles.savedMenu} role="group" aria-label="Saved views">
                  {savedViews.length > 0 ? savedViews.map(view => (
                    <div key={view.id} style={{ display: 'flex', alignItems: 'center', gap: spacing.xs }}>
                      <ButtonBase
                        type="button"
                        className={styles.savedOption}
                        aria-pressed={activeSavedId === view.id}
                        onClick={() => handleApplySavedView(view)}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{view.name}</span>
                      </ButtonBase>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${view.name}`}
                        onClick={() => handleDeleteSavedView(view.id)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </Button>
                    </div>
                  )) : (
                    <div style={{ padding: spacing.sm, fontSize: typography.sizeSm, color: colors.textSecondary }}>
                      No saved views
                    </div>
                  )}
                  <div style={{ height: 1, background: colors.border, margin: `${spacing.xs} 0` }} />
                  <ButtonBase
                    type="button"
                    className={styles.savedOption}
                    style={{ color: colors.link, fontWeight: typography.weightMedium }}
                    onClick={() => {
                      setSavedMenuOpen(false)
                      setSaveViewName('')
                      setSaveModalOpen(true)
                    }}
                  >
                    Save current view
                  </ButtonBase>
                </div>
              )}
            </div>
          </div>
        )}
      />

      {exportError && (
        <div style={{ marginBottom: spacing.lg }}>
          <Notice variant="error">{exportError}</Notice>
        </div>
      )}

      {tuitionViewMode === 'contribution' ? (
        <ProgramContributionSection
          periodPreset={periodPreset}
          customFrom={customFrom}
          customTo={customTo}
          onPeriodPresetChange={next => {
            setPeriodPreset(next)
            setPage(1)
            setActiveSavedId(null)
          }}
          onSwitchToTuition={() => setTuitionViewMode('tuition')}
          onOpenCustomDates={() => {
            setDraftMovement(movementFilter)
            setDraftInstrument(instrumentFilter)
            setDraftProgram(programFilter)
            setDraftInstructor(instructorFilter)
            setDraftFrom(payload?.period?.from || '')
            setDraftTo(payload?.period?.to || '')
            setFilterDrawerOpen(true)
          }}
        />
      ) : loading && !payload ? (
        <LoadingSkeleton label="Loading tuition report">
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
                {[0, 1, 2, 3, 4].map(idx => (
                  <SkeletonBlock key={idx} width="100%" height={34} />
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
            icon={<Repeat />}
            title="Tuition reporting is unavailable"
            description="Enrollment billing terms for this school are currently under review."
          />
        </DenseSectionPanel>
      ) : (
        <div style={{ display: 'grid', gap: spacing.xl, minWidth: 0 }}>
          <ReportKpiStrip
            cards={resolvedKpiCards}
            configs={kpiConfigs}
            defaults={TUITION_DEFAULT_KPI_CARDS}
            catalog={TUITION_KPI_CATALOG}
            filterFields={filterFieldOptions}
            onSaveConfigs={handleSaveKpis}
          />

          {payload?.incompleteData && payload.incompleteData.length > 0 && (
            <Notice variant="warning">
              Incomplete history: {payload.incompleteData.join(' · ')}
            </Notice>
          )}

          <div style={{ minWidth: 0 }}>
            <RichDataTable<TuitionReportRow, TuitionSortKey>
              ariaLabel="Recurring tuition"
              preferenceSchema={REPORTING_TUITION_TABLE_SCHEMA}
              preferenceState={preferenceState}
              rows={rows}
              columns={columns}
              getRowKey={row => row.enrollmentId}
              loading={loading}
              sort={sort}
              onSortChange={nextSort => {
                updatePreferences({ ...preferences, sort: nextSort })
                setPage(1)
              }}
              onRowClick={row => setSelectedRow(row)}
              activeRowKey={selectedRow?.enrollmentId}
              emptyContent="No matching subscriptions"
              search={(
                <TableSearchControl
                  label="Search tuition"
                  placeholder="Search account holders, students, programs, or instructors"
                  value={searchInput}
                  onChange={setSearchInput}
                  onSearch={() => {
                    setAppliedSearch(searchInput.trim())
                    setPage(1)
                    setActiveSavedId(null)
                  }}
                  onClear={() => {
                    setSearchInput('')
                    setAppliedSearch('')
                    setPage(1)
                    setActiveSavedId(null)
                  }}
                />
              )}
              filters={(
                <TableFiltersButton
                  count={appliedFilterCount}
                  onClick={() => {
                    setDraftMovement(movementFilter)
                    setDraftInstrument(instrumentFilter)
                    setDraftProgram(programFilter)
                    setDraftInstructor(instructorFilter)
                    setDraftFrom(customFrom)
                    setDraftTo(customTo)
                    setFilterDrawerOpen(true)
                  }}
                  onClear={() => {
                    setMovementFilter('')
                    setInstrumentFilter('')
                    setProgramFilter('')
                    setInstructorFilter('')
                    setPage(1)
                    setActiveSavedId(null)
                  }}
                />
              )}
              displayToolbar={(
                <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                  <Select
                    controlSize="toolbar"
                    aria-label="View"
                    fullWidth={false}
                    value={tuitionViewMode}
                    onChange={event => {
                      setTuitionViewMode(event.target.value as 'tuition' | 'contribution')
                    }}
                  >
                    <option value="tuition">Recurring tuition</option>
                    <option value="contribution">Estimated contribution</option>
                  </Select>
                  <Select
                    controlSize="toolbar"
                    aria-label="Date range"
                    fullWidth={false}
                    value={periodPreset}
                    onChange={event => {
                      const next = event.target.value as ReportPeriodPreset
                      setPeriodPreset(next)
                      setPage(1)
                      setActiveSavedId(null)
                      if (next === 'custom' && (!customFrom || !customTo)) {
                        setDraftMovement(movementFilter)
                        setDraftInstrument(instrumentFilter)
                        setDraftProgram(programFilter)
                        setDraftInstructor(instructorFilter)
                        setDraftFrom(payload?.period?.from || '')
                        setDraftTo(payload?.period?.to || '')
                        setFilterDrawerOpen(true)
                      }
                    }}
                  >
                    {REPORT_PERIOD_OPTIONS.map(option => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </Select>
                </div>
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
                    {(pagination?.totalRows ?? rows.length) === 1 ? 'subscription' : 'subscriptions'}
                    {rec ? ` · Opening ${formatMoney(rec.openingMonthlyCents)} → Closing ${formatMoney(rec.closingMonthlyCents)}` : ''}
                  </TableResultCount>
                </div>
              )}
            />

            {pagination && pagination.totalRows > 0 && (
              <TablePagination
                ariaLabel="Tuition pagination"
                page={pagination.page}
                pageCount={pagination.totalPages}
                onPageChange={nextPage => setPage(nextPage)}
                pageSize={pageSize}
                pageSizeOptions={[...REPORT_PAGE_SIZES]}
                itemLabel="subscriptions"
                onPageSizeChange={nextSize => {
                  updatePreferences({ ...preferences, pageSize: nextSize })
                  setPage(1)
                }}
              />
            )}
          </div>
        </div>
      )}

      {/* Filters SlidePanel */}
      <SlidePanel
        isOpen={filterDrawerOpen}
        onClose={() => setFilterDrawerOpen(false)}
        width="min(400px, 100vw)"
        ariaLabel="Filters"
      >
        <SlidePanelHeader title="Filters" onClose={() => setFilterDrawerOpen(false)} />
        <div className={styles.drawerBody}>
          <FieldGrid columns={1}>
            <Select
              label="Subscription change"
              value={draftMovement}
              onChange={event => setDraftMovement(event.target.value as SubscriptionMovement | '')}
            >
              <option value="">All subscriptions</option>
              <option value="started">Started</option>
              <option value="returned">Returned from pause</option>
              <option value="paused">Paused</option>
              <option value="ended">Ended</option>
              <option value="price-changed">Price changed</option>
              <option value="scheduled-future">Scheduled future</option>
              <option value="incomplete">Incomplete history</option>
            </Select>

            {(payload?.availableInstruments?.length ?? 0) > 0 && (
              <Select
                label="Instrument"
                value={draftInstrument}
                onChange={event => setDraftInstrument(event.target.value)}
              >
                <option value="">All instruments</option>
                {(payload?.availableInstruments ?? []).map(inst => (
                  <option key={inst} value={inst}>{inst}</option>
                ))}
              </Select>
            )}

            {(payload?.availablePrograms?.length ?? 0) > 0 && (
              <Select
                label="Program"
                value={draftProgram}
                onChange={event => setDraftProgram(event.target.value)}
              >
                <option value="">All programs</option>
                {(payload?.availablePrograms ?? []).map(prog => (
                  <option key={prog} value={prog}>{prog}</option>
                ))}
              </Select>
            )}

            {(payload?.availableInstructors?.length ?? 0) > 0 && (
              <Select
                label="Instructor"
                value={draftInstructor}
                onChange={event => setDraftInstructor(event.target.value)}
              >
                <option value="">All instructors</option>
                {(payload?.availableInstructors ?? []).map(inst => (
                  <option key={inst} value={inst}>{inst}</option>
                ))}
              </Select>
            )}

            {periodPreset === 'custom' && (
              <>
                <Input type="date" label="From" value={draftFrom} onChange={event => setDraftFrom(event.target.value)} />
                <Input type="date" label="To" value={draftTo} onChange={event => setDraftTo(event.target.value)} />
              </>
            )}
          </FieldGrid>
        </div>
        <div className={styles.drawerFooter}>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setDraftMovement('')
              setDraftInstrument('')
              setDraftProgram('')
              setDraftInstructor('')
              setMovementFilter('')
              setInstrumentFilter('')
              setProgramFilter('')
              setInstructorFilter('')
              setPage(1)
              setActiveSavedId(null)
              setFilterDrawerOpen(false)
            }}
          >
            Clear filters
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              setMovementFilter(draftMovement)
              setInstrumentFilter(draftInstrument)
              setProgramFilter(draftProgram)
              setInstructorFilter(draftInstructor)
              if (periodPreset === 'custom' && draftFrom && draftTo && draftFrom <= draftTo) {
                setCustomFrom(draftFrom)
                setCustomTo(draftTo)
              }
              setPage(1)
              setActiveSavedId(null)
              setFilterDrawerOpen(false)
            }}
          >
            Submit search
          </Button>
        </div>
      </SlidePanel>

      {/* Read-only Subscription Detail SlidePanel */}
      <SlidePanel
        isOpen={Boolean(selectedRow)}
        onClose={() => setSelectedRow(null)}
        width="min(520px, 100vw)"
        ariaLabel={selectedRow ? selectedRow.studentName : 'Subscription'}
      >
        {selectedRow && (
          <>
            <SlidePanelHeader
              title={selectedRow.studentName}
              onClose={() => setSelectedRow(null)}
              actions={(
                <ContactProfileLink
                  name="Contacts"
                  href={selectedRow.holderPersonId
                    ? `/dashboard/contacts/${encodeURIComponent(selectedRow.holderPersonId)}`
                    : `/dashboard/contacts?search=${encodeURIComponent(selectedRow.holderName)}`}
                  style={{ fontSize: typography.sizeBase, color: colors.link, fontWeight: typography.weightMedium }}
                />
              )}
            />
            <div className={styles.drawerBody}>
              <DenseSectionPanel title="Recurring tuition" headingLevel="h3">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.lg }}>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Opening monthly</div>
                    <div className={styles.kpiValue}>{formatMoney(selectedRow.openingMonthlyCents)}</div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Closing monthly</div>
                    <div className={styles.kpiValue}>{formatMoney(selectedRow.closingMonthlyCents)}</div>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.md, marginTop: spacing.lg, paddingTop: spacing.md, borderTop: `1px solid ${colors.borderLight}` }}>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Account holder</div>
                    <div>{selectedRow.holderName}</div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Program</div>
                    <div>{selectedRow.programName}</div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Effective date</div>
                    <div className={styles.tabular}>{formatDateOnly(selectedRow.effectiveDate)}</div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Cadence</div>
                    <div>{selectedRow.cadence || 'Unavailable'}</div>
                  </div>
                  {selectedRow.futureChangeLabel && (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Scheduled future change</div>
                      <div>{selectedRow.futureChangeLabel}</div>
                    </div>
                  )}
                </div>
              </DenseSectionPanel>
            </div>
          </>
        )}
      </SlidePanel>

      <Modal isOpen={saveModalOpen} onClose={() => setSaveModalOpen(false)} size="sm">
        <ModalHeader title="Save view" onClose={() => setSaveModalOpen(false)} />
        <ModalBody>
          <Input
            label="View name"
            placeholder="Monthly tuition changes"
            value={saveViewName}
            maxLength={80}
            onChange={event => setSaveViewName(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter') handleSaveView() }}
          />
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="secondary" onClick={() => setSaveModalOpen(false)}>Cancel</Button>
          <Button type="button" variant="primary" disabled={!saveViewName.trim()} onClick={handleSaveView}>Save</Button>
        </ModalFooter>
      </Modal>
    </PageContainer>
  )
}

'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, CalendarCheck, ChevronDown, Trash2 } from 'lucide-react'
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
  type ResolvedKpiCard,
} from '@/lib/reporting-kpi-cards'
import {
  MAKEUPS_DEFAULT_KPI_CARDS,
  MAKEUPS_KPI_CATALOG,
  MAKEUPS_KPI_PRESETS,
  type AttendanceCategory,
  type MakeupCreditState,
  type MakeupsReportRow,
  type MakeupsReportSummary,
  type MakeupsSortKey,
} from '@/lib/reporting-makeups'
import { REPORTING_MAKEUPS_TABLE_SCHEMA } from '@/lib/reporting-makeups-preferences'
import { AskReportingDrawer } from './AskReportingDrawer'
import { ReportKpiStrip } from './ReportKpiStrip'
import styles from './PaymentsReportView.module.css'

type SavedMakeupsFilters = {
  attendance: AttendanceCategory | ''
  makeupStatus: MakeupCreditState | ''
  instrument: string
  instructor: string
  search: string
}

type MakeupsApiPayload = {
  unavailable?: boolean
  error?: string
  period?: ResolvedReportPeriod
  summary?: MakeupsReportSummary
  kpiValues?: Record<string, number | null>
  incompleteData?: string[]
  availableInstruments?: string[]
  availableInstructors?: string[]
  pagination?: {
    page: number
    pageSize: number
    totalRows: number
    totalPages: number
  }
  rows?: MakeupsReportRow[]
}

const REPORT_ID = 'makeups'

function formatDateOnly(isoDay: string | null): string {
  if (!isoDay) return '—'
  const parsed = new Date(`${isoDay}T12:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return isoDay
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

export default function MakeupsReportView() {
  const preferenceState = useTablePreferences(REPORTING_MAKEUPS_TABLE_SCHEMA)
  const { preferences, updatePreferences } = preferenceState

  const [periodPreset, setPeriodPreset] = useState<ReportPeriodPreset>('last-30-days')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [attendanceFilter, setAttendanceFilter] = useState<AttendanceCategory | ''>('')
  const [makeupStatusFilter, setMakeupStatusFilter] = useState<MakeupCreditState | ''>('')
  const [instrumentFilter, setInstrumentFilter] = useState('')
  const [instructorFilter, setInstructorFilter] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(1)

  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false)
  const [draftAttendance, setDraftAttendance] = useState<AttendanceCategory | ''>('')
  const [draftMakeupStatus, setDraftMakeupStatus] = useState<MakeupCreditState | ''>('')
  const [draftInstrument, setDraftInstrument] = useState('')
  const [draftInstructor, setDraftInstructor] = useState('')
  const [draftFrom, setDraftFrom] = useState('')
  const [draftTo, setDraftTo] = useState('')

  const [kpiConfigs, setKpiConfigs] = useState<CustomKpiCardConfig[]>(MAKEUPS_DEFAULT_KPI_CARDS)
  const [kpiStorageKey, setKpiStorageKey] = useState<string | null>(null)

  const [savedViews, setSavedViews] = useState<SavedReportView<SavedMakeupsFilters>[]>([])
  const [savedStorageKey, setSavedStorageKey] = useState<string | null>(null)
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null)
  const [savedMenuOpen, setSavedMenuOpen] = useState(false)
  const [saveModalOpen, setSaveModalOpen] = useState(false)
  const [saveViewName, setSaveViewName] = useState('')

  const [selectedRow, setSelectedRow] = useState<MakeupsReportRow | null>(null)
  const [loading, setLoading] = useState(true)
  const [payload, setPayload] = useState<MakeupsApiPayload | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const savedMenuRef = useRef<HTMLDivElement>(null)
  const pageSize = preferences.pageSize ?? 50
  const sortKey = (preferences.sort?.key as MakeupsSortKey) || 'lessonDate'
  const sortDir = preferences.sort?.direction || 'desc'
  const sort: DataTableSort<MakeupsSortKey> = { key: sortKey, direction: sortDir }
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
            setSavedViews(normalizeSavedReportViews<SavedMakeupsFilters>(
              JSON.parse(rawViews),
              REPORT_ID,
              REPORTING_MAKEUPS_TABLE_SCHEMA.columnIds,
            ))
          }
          const rawKpis = window.localStorage.getItem(cardsKey)
          if (rawKpis) {
            setKpiConfigs(normalizeCustomKpiCards(JSON.parse(rawKpis), MAKEUPS_KPI_CATALOG, MAKEUPS_DEFAULT_KPI_CARDS))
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
    if (attendanceFilter) params.set('attendance', attendanceFilter)
    if (makeupStatusFilter) params.set('makeupStatus', makeupStatusFilter)
    if (instrumentFilter) params.set('instrument', instrumentFilter)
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
    attendanceFilter,
    makeupStatusFilter,
    instrumentFilter,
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
    void fetch(`/api/reporting/makeups?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async response => {
        const data = await response.json() as MakeupsApiPayload
        if (cancelled) return
        if (!response.ok) {
          setPayload(null)
          setErrorMessage(data.error || 'Could not load makeups report.')
          return
        }
        setPayload(data)
      })
      .catch(err => {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return
        setPayload(null)
        setErrorMessage('Could not load makeups report.')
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
    (attendanceFilter ? 1 : 0) +
    (makeupStatusFilter ? 1 : 0) +
    (instrumentFilter ? 1 : 0) +
    (instructorFilter ? 1 : 0)

  const rows = useMemo(() => payload?.rows ?? [], [payload?.rows])

  const handleSaveKpis = (next: CustomKpiCardConfig[]) => {
    const normalized = normalizeCustomKpiCards(next, MAKEUPS_KPI_CATALOG, MAKEUPS_DEFAULT_KPI_CARDS)
    setKpiConfigs(normalized)
    if (kpiStorageKey) {
      try { window.localStorage.setItem(kpiStorageKey, JSON.stringify(normalized)) } catch { /* Session fallback. */ }
    }
  }

  const persistSavedViews = (next: SavedReportView<SavedMakeupsFilters>[]) => {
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
      : { preset: periodPreset === 'custom' ? 'last-30-days' : periodPreset }
    const nextView: SavedReportView<SavedMakeupsFilters> = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `view-${Date.now()}`,
      name: trimmed.slice(0, 80),
      reportId: REPORT_ID,
      period: periodSpec,
      filters: {
        attendance: attendanceFilter,
        makeupStatus: makeupStatusFilter,
        instrument: instrumentFilter,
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

  const handleApplySavedView = (view: SavedReportView<SavedMakeupsFilters>) => {
    if (view.period.preset === 'custom') {
      setPeriodPreset('custom')
      setCustomFrom(view.period.from)
      setCustomTo(view.period.to)
    } else {
      setPeriodPreset(view.period.preset)
      setCustomFrom('')
      setCustomTo('')
    }
    setAttendanceFilter(view.filters.attendance || '')
    setMakeupStatusFilter(view.filters.makeupStatus || '')
    setInstrumentFilter(view.filters.instrument || '')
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
      const response = await fetch(`/api/reporting/makeups?${params.toString()}`, { cache: 'no-store' })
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
      anchor.download = `odeon-makeups-${mode}-${payload?.period?.today || 'report'}.csv`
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

  const resolvedKpiCards: ResolvedKpiCard[] = useMemo(() => {
    return kpiConfigs.map(cfg => {
      const def = MAKEUPS_KPI_CATALOG.find(m => m.id === cfg.metricId)
      const rawVal = kpiValues ? (kpiValues[cfg.id] ?? null) : null
      let subtext: string | null = null
      if (cfg.filterKey && cfg.filterValue) {
        subtext = cfg.filterValue
      } else if (cfg.metricId === 'makeupsOwed') {
        subtext = 'Unbooked lesson credits'
      } else if (cfg.metricId === 'missedLessons' && summary?.canceledCount) {
        subtext = `${summary.canceledCount} canceled`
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
          : cfg.metricId === 'makeupsOwed'
            ? () => { setMakeupStatusFilter(curr => curr === 'owed' ? '' : 'owed'); setPage(1) }
            : cfg.metricId === 'bookedMakeups'
              ? () => { setMakeupStatusFilter(curr => curr === 'booked' ? '' : 'booked'); setPage(1) }
              : cfg.metricId === 'missedLessons'
                ? () => { setAttendanceFilter(curr => curr === 'missed' ? '' : 'missed'); setPage(1) }
                : cfg.metricId === 'unmarkedLessons'
                  ? () => { setAttendanceFilter(curr => curr === 'unmarked' ? '' : 'unmarked'); setPage(1) }
                  : undefined,
        active: (cfg.filterKey === 'instrument' && instrumentFilter === cfg.filterValue)
          || (cfg.metricId === 'makeupsOwed' && makeupStatusFilter === 'owed')
          || (cfg.metricId === 'bookedMakeups' && makeupStatusFilter === 'booked')
          || (cfg.metricId === 'missedLessons' && attendanceFilter === 'missed')
          || (cfg.metricId === 'unmarkedLessons' && attendanceFilter === 'unmarked'),
      }
    })
  }, [kpiConfigs, kpiValues, summary, instrumentFilter, makeupStatusFilter, attendanceFilter])

  const columns: DataTableColumn<MakeupsReportRow, MakeupsSortKey>[] = [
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
      id: 'instructor',
      header: 'Instructor',
      width: '145px',
      sortable: true,
      sortKey: 'instructor',
      render: row => <span style={{ color: colors.textSecondary }}>{row.instructorName || '—'}</span>,
    },
    {
      id: 'attendance',
      header: 'Attendance',
      width: '135px',
      render: row => <Badge size="sm" variant={row.attendanceTone}>{row.attendanceLabel}</Badge>,
    },
    {
      id: 'bookedOrExpiry',
      header: 'Booked / Expires',
      width: '185px',
      sortable: true,
      sortKey: 'expiresAt',
      render: row => {
        if (row.bookedLessonDate) {
          return (
            <span className={styles.tabular} style={{ color: colors.text }}>
              Booked {formatDateOnly(row.bookedLessonDate)}
            </span>
          )
        }
        if (row.makeupStatus === 'owed') {
          return (
            <span className={styles.tabular} style={{ color: colors.text }}>
              {row.expiresDate ? `Owed · expires ${formatDateOnly(row.expiresDate)}` : 'Owed'}
            </span>
          )
        }
        if (row.makeupStatus === 'used' || row.makeupStatus === 'expired' || row.makeupStatus === 'forfeited') {
          return <span style={{ color: colors.textSecondary }}>{row.makeupStatusLabel}</span>
        }
        return <span style={{ color: colors.textSecondary }}>—</span>
      },
    },
    {
      id: 'instrument',
      header: 'Instrument',
      width: '120px',
      render: row => <span style={{ color: colors.textSecondary }}>{row.instrument || '—'}</span>,
    },
    {
      id: 'lessonDate',
      header: 'Missed lesson',
      width: '130px',
      sortable: true,
      sortKey: 'lessonDate',
      render: row => <span className={styles.tabular}>{formatDateOnly(row.lessonDate)}</span>,
    },
    {
      id: 'policyNote',
      header: 'Policy outcome',
      width: 'minmax(150px, 1fr)',
      render: row => <span style={{ color: colors.textSecondary }}>{row.policyOutcome || '—'}</span>,
    },
  ]

  const activeSavedView = savedViews.find(v => v.id === activeSavedId)
  const pagination = payload?.pagination
  const unavailable = payload?.unavailable === true

  return (
    <PageContainer>
      <PageHeader
        breadcrumbs={[{ label: 'Reporting', href: '/dashboard/reporting/payments' }]}
        title="Makeups"
        right={(
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>
            <AskReportingDrawer report="makeups" params={buildQueryParams()} />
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

      {loading && !payload ? (
        <LoadingSkeleton label="Loading makeups report">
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
            icon={<CalendarCheck />}
            title="Makeups reporting is unavailable"
            description="Attendance and makeup records for this school are currently under review."
          />
        </DenseSectionPanel>
      ) : (
        <div style={{ display: 'grid', gap: spacing.xl, minWidth: 0 }}>
          <ReportKpiStrip
            cards={resolvedKpiCards}
            configs={kpiConfigs}
            defaults={MAKEUPS_DEFAULT_KPI_CARDS}
            presets={MAKEUPS_KPI_PRESETS}
            onSaveConfigs={handleSaveKpis}
          />

          {payload?.incompleteData && payload.incompleteData.length > 0 && (
            <Notice variant="warning">
              Incomplete data: {payload.incompleteData.join(' · ')}
            </Notice>
          )}

          <div style={{ minWidth: 0 }}>
            <RichDataTable<MakeupsReportRow, MakeupsSortKey>
              ariaLabel="Missed lessons and makeups"
              preferenceSchema={REPORTING_MAKEUPS_TABLE_SCHEMA}
              preferenceState={preferenceState}
              rows={rows}
              columns={columns}
              getRowKey={row => `${row.occurrenceId}:${row.studentId}`}
              loading={loading}
              sort={sort}
              onSortChange={nextSort => {
                updatePreferences({ ...preferences, sort: nextSort })
                setPage(1)
              }}
              onRowClick={row => setSelectedRow(row)}
              activeRowKey={selectedRow ? `${selectedRow.occurrenceId}:${selectedRow.studentId}` : undefined}
              emptyContent="No matching lessons"
              search={(
                <TableSearchControl
                  label="Search makeups"
                  placeholder="Search students, account holders, instructors, or policy notes"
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
                    setDraftAttendance(attendanceFilter)
                    setDraftMakeupStatus(makeupStatusFilter)
                    setDraftInstrument(instrumentFilter)
                    setDraftInstructor(instructorFilter)
                    setDraftFrom(customFrom)
                    setDraftTo(customTo)
                    setFilterDrawerOpen(true)
                  }}
                  onClear={() => {
                    setAttendanceFilter('')
                    setMakeupStatusFilter('')
                    setInstrumentFilter('')
                    setInstructorFilter('')
                    setPage(1)
                    setActiveSavedId(null)
                  }}
                />
              )}
              displayToolbar={(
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
                      setDraftAttendance(attendanceFilter)
                      setDraftMakeupStatus(makeupStatusFilter)
                      setDraftInstrument(instrumentFilter)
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
                    {(pagination?.totalRows ?? rows.length) === 1 ? 'lesson' : 'lessons'}
                    {summary ? ` · ${summary.owedCount} owed · ${summary.bookedCount} booked · ${summary.usedCount} used` : ''}
                  </TableResultCount>
                </div>
              )}
            />

            {pagination && pagination.totalRows > 0 && (
              <TablePagination
                ariaLabel="Makeups pagination"
                page={pagination.page}
                pageCount={pagination.totalPages}
                onPageChange={nextPage => setPage(nextPage)}
                pageSize={pageSize}
                pageSizeOptions={[...REPORT_PAGE_SIZES]}
                itemLabel="lessons"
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
              label="Attendance"
              value={draftAttendance}
              onChange={event => setDraftAttendance(event.target.value as AttendanceCategory | '')}
            >
              <option value="">All attendance</option>
              <option value="missed">Missed (No-show / Excused)</option>
              <option value="canceled">Canceled</option>
              <option value="unmarked">Unmarked</option>
              <option value="attended">Attended</option>
            </Select>

            <Select
              label="Makeup status"
              value={draftMakeupStatus}
              onChange={event => setDraftMakeupStatus(event.target.value as MakeupCreditState | '')}
            >
              <option value="">All makeup states</option>
              <option value="owed">Still owed (unbooked)</option>
              <option value="booked">Booked</option>
              <option value="used">Used</option>
              <option value="expired">Expired</option>
              <option value="forfeited">Forfeited</option>
              <option value="none">No makeup awarded</option>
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
              setDraftAttendance('')
              setDraftMakeupStatus('')
              setDraftInstrument('')
              setDraftInstructor('')
              setAttendanceFilter('')
              setMakeupStatusFilter('')
              setInstrumentFilter('')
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
              setAttendanceFilter(draftAttendance)
              setMakeupStatusFilter(draftMakeupStatus)
              setInstrumentFilter(draftInstrument)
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

      {/* Read-only Makeup & Lesson Detail SlidePanel */}
      <SlidePanel
        isOpen={Boolean(selectedRow)}
        onClose={() => setSelectedRow(null)}
        width="min(520px, 100vw)"
        ariaLabel={selectedRow ? selectedRow.studentName : 'Lesson makeup trace'}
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
                    ? `/dashboard/contacts?contact=${encodeURIComponent(selectedRow.holderPersonId)}`
                    : selectedRow.accountId
                      ? `/dashboard/contacts?account=${encodeURIComponent(selectedRow.accountId)}`
                      : '/dashboard/contacts'}
                  style={{ fontSize: typography.sizeBase, color: colors.link, fontWeight: typography.weightMedium }}
                />
              )}
            />
            <div className={styles.drawerBody}>
              <DenseSectionPanel title="Original lesson" headingLevel="h3">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.md }}>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Account holder</div>
                    <div>{selectedRow.holderName}</div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Lesson date</div>
                    <div className={styles.tabular}>{formatDateOnly(selectedRow.lessonDate)}</div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Attendance</div>
                    <div style={{ marginTop: spacing.xs }}>
                      <Badge size="sm" variant={selectedRow.attendanceTone}>{selectedRow.attendanceLabel}</Badge>
                    </div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Instructor</div>
                    <div>{selectedRow.instructorName || '—'}</div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Program</div>
                    <div>{selectedRow.programName}</div>
                  </div>
                </div>
              </DenseSectionPanel>

              <DenseSectionPanel title="Makeup credit" headingLevel="h3">
                {!selectedRow.creditId ? (
                  <div style={{ display: 'grid', gap: spacing.sm }}>
                    <div>
                      <Badge size="sm" variant={selectedRow.makeupStatusTone}>{selectedRow.makeupStatusLabel}</Badge>
                    </div>
                    <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                      No makeup credit issued for this lesson.
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.md }}>
                    <div>
                      <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Status</div>
                      <div style={{ marginTop: spacing.xs }}>
                        <Badge size="sm" variant={selectedRow.makeupStatusTone}>{selectedRow.makeupStatusLabel}</Badge>
                      </div>
                    </div>
                    {selectedRow.bookedLessonDate && (
                      <div>
                        <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Booked for</div>
                        <div className={styles.tabular}>{formatDateOnly(selectedRow.bookedLessonDate)}</div>
                      </div>
                    )}
                    <div>
                      <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Expires</div>
                      <div className={styles.tabular}>
                        {selectedRow.expiresDate
                          ? formatDateOnly(selectedRow.expiresDate)
                          : (selectedRow.makeupStatus === 'owed' || selectedRow.makeupStatus === 'booked')
                            ? 'No expiration'
                            : '—'}
                      </div>
                    </div>
                    {selectedRow.noticeHours !== null && (
                      <div>
                        <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Notice given</div>
                        <div className={styles.tabular}>{selectedRow.noticeHours} hours</div>
                      </div>
                    )}
                    {selectedRow.reinstated && (
                      <div>
                        <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Reinstated</div>
                        <div className={styles.tabular}>{formatDateOnly(selectedRow.reinstatedDate)}</div>
                      </div>
                    )}
                    {selectedRow.policyOutcome && (
                      <div style={{ gridColumn: '1 / -1' }}>
                        <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Policy note</div>
                        <div>{selectedRow.policyOutcome}</div>
                      </div>
                    )}
                  </div>
                )}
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
            placeholder="Unbooked makeups"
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

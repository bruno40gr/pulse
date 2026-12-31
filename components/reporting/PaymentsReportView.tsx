'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, ChevronDown, CreditCard, Trash2 } from 'lucide-react'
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
  PAYMENTS_DEFAULT_KPI_CARDS,
  PAYMENTS_KPI_CATALOG,
  PAYMENTS_KPI_PRESETS,
  type AgingBucketKey,
  type PaymentsQuickFilter,
  type PaymentsReportRow,
  type PaymentsReportSummary,
} from '@/lib/reporting-payments'
import { REPORTING_PAYMENTS_TABLE_SCHEMA } from '@/lib/reporting-payments-preferences'
import { AskReportingDrawer } from './AskReportingDrawer'
import { ReportKpiStrip } from './ReportKpiStrip'
import { ReportingInvoiceModal, type ReportingInvoiceModalData } from './ReportingInvoiceModal'
import styles from './PaymentsReportView.module.css'

type PaymentsSortKey = 'oldestDue' | 'overdue' | 'outstanding' | 'holderName'

type SavedPaymentFilters = {
  show: PaymentsQuickFilter
  bucket: AgingBucketKey | ''
  method: string
  search: string
}

type PaymentsApiPayload = {
  unavailable?: boolean
  error?: string
  period?: ResolvedReportPeriod
  summary?: PaymentsReportSummary
  kpiValues?: Record<string, number | null>
  incompleteData?: string[]
  pagination?: {
    page: number
    pageSize: number
    totalRows: number
    totalPages: number
  }
  rows?: PaymentsReportRow[]
}

const REPORT_ID = 'payments'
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

export default function PaymentsReportView() {
  const preferenceState = useTablePreferences(REPORTING_PAYMENTS_TABLE_SCHEMA)
  const { preferences, updatePreferences } = preferenceState

  const [periodPreset, setPeriodPreset] = useState<ReportPeriodPreset>('last-30-days')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [showFilter, setShowFilter] = useState<PaymentsQuickFilter>('open')
  const [bucketFilter, setBucketFilter] = useState<AgingBucketKey | ''>('')
  const [methodFilter, setMethodFilter] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(1)

  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false)
  const [draftShow, setDraftShow] = useState<PaymentsQuickFilter>('open')
  const [draftBucket, setDraftBucket] = useState<AgingBucketKey | ''>('')
  const [draftMethod, setDraftMethod] = useState('')
  const [draftFrom, setDraftFrom] = useState('')
  const [draftTo, setDraftTo] = useState('')

  const [kpiConfigs, setKpiConfigs] = useState<CustomKpiCardConfig[]>(PAYMENTS_DEFAULT_KPI_CARDS)
  const [kpiStorageKey, setKpiStorageKey] = useState<string | null>(null)

  const [savedViews, setSavedViews] = useState<SavedReportView<SavedPaymentFilters>[]>([])
  const [savedStorageKey, setSavedStorageKey] = useState<string | null>(null)
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null)
  const [savedMenuOpen, setSavedMenuOpen] = useState(false)
  const [saveModalOpen, setSaveModalOpen] = useState(false)
  const [saveViewName, setSaveViewName] = useState('')

  const [selectedRow, setSelectedRow] = useState<PaymentsReportRow | null>(null)
  const [selectedInvoice, setSelectedInvoice] = useState<ReportingInvoiceModalData | null>(null)
  const [loading, setLoading] = useState(true)
  const [payload, setPayload] = useState<PaymentsApiPayload | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const savedMenuRef = useRef<HTMLDivElement>(null)
  const pageSize = preferences.pageSize ?? 50
  const sort: DataTableSort<PaymentsSortKey> = {
    key: (preferences.sort?.key as PaymentsSortKey) || 'oldestDue',
    direction: preferences.sort?.direction || 'asc',
  }
  const kpiParamString = useMemo(() => JSON.stringify(kpiConfigs), [kpiConfigs])

  // Hydrate tenant/membership-scoped saved views and custom KPI cards after identity resolves.
  useEffect(() => {
    let cancelled = false
    const tenantId = getActiveTenantId()
    void loadAccountContext(tenantId)
      .then(account => {
        if (cancelled || getActiveTenantId() !== tenantId) return
        const key = savedReportViewsStorageKey(tenantId, account.membershipId, REPORT_ID)
        const cardsKey = `${reportKpiStorageKey(tenantId, account.membershipId, REPORT_ID)}:v2`
        setSavedStorageKey(key)
        setKpiStorageKey(cardsKey)
        try {
          const raw = window.localStorage.getItem(key)
          if (raw) {
            const restored = normalizeSavedReportViews<SavedPaymentFilters>(
              JSON.parse(raw),
              REPORT_ID,
              REPORTING_PAYMENTS_TABLE_SCHEMA.columnIds,
            )
            setSavedViews(restored)
          }
          const rawKpis = window.localStorage.getItem(cardsKey)
          if (rawKpis) {
            setKpiConfigs(normalizeCustomKpiCards(JSON.parse(rawKpis), PAYMENTS_KPI_CATALOG, PAYMENTS_DEFAULT_KPI_CARDS))
          }
        } catch { /* Ignore malformed local storage. */ }
      })
      .catch(() => { /* Saved views stay session-only when account context is unavailable. */ })
    return () => { cancelled = true }
  }, [])

  // Dismiss saved views popover on outside click or Escape.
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
      show: showFilter,
      page: String(page),
      pageSize: String(pageSize),
      sortBy: sort.key,
      sortDir: sort.direction,
      kpis: kpiParamString,
    })
    if (periodPreset === 'custom' && customFrom && customTo) {
      params.set('from', customFrom)
      params.set('to', customTo)
    }
    if (bucketFilter) params.set('bucket', bucketFilter)
    if (methodFilter) params.set('method', methodFilter)
    if (appliedSearch) params.set('search', appliedSearch)
    if (extra) {
      for (const [k, v] of Object.entries(extra)) params.set(k, v)
    }
    return params
  }, [periodPreset, customFrom, customTo, showFilter, bucketFilter, methodFilter, appliedSearch, page, pageSize, sort.key, sort.direction, kpiParamString])

  // Load report on entry and whenever filters, period, or pagination change (no polling).
  useEffect(() => {
    if (periodPreset === 'custom' && (!customFrom || !customTo || customFrom > customTo)) return
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setErrorMessage(null)

    const params = buildQueryParams()
    void fetch(`/api/reporting/payments?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async response => {
        const data = await response.json() as PaymentsApiPayload
        if (cancelled) return
        if (!response.ok) {
          setPayload(null)
          setErrorMessage(data.error || 'Could not load payments report.')
          return
        }
        setPayload(data)
      })
      .catch(err => {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return
        setPayload(null)
        setErrorMessage('Could not load payments report.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [buildQueryParams, periodPreset, customFrom, customTo])

  const appliedFilterCount = (showFilter !== 'open' ? 1 : 0) + (bucketFilter ? 1 : 0) + (methodFilter ? 1 : 0)

  const sortedRows = useMemo(() => payload?.rows ?? [], [payload?.rows])

  const persistSavedViews = (next: SavedReportView<SavedPaymentFilters>[]) => {
    setSavedViews(next)
    if (savedStorageKey) {
      try {
        window.localStorage.setItem(savedStorageKey, JSON.stringify(next))
      } catch { /* Session-only fallback. */ }
    }
  }

  const handleSaveView = () => {
    const trimmed = saveViewName.trim()
    if (!trimmed) return
    const periodSpec: ReportPeriodSpec = periodPreset === 'custom' && customFrom && customTo
      ? { preset: 'custom', from: customFrom, to: customTo }
      : { preset: periodPreset === 'custom' ? 'last-30-days' : periodPreset }
    const nextView: SavedReportView<SavedPaymentFilters> = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `view-${Date.now()}`,
      name: trimmed.slice(0, 80),
      reportId: REPORT_ID,
      period: periodSpec,
      filters: {
        show: showFilter,
        bucket: bucketFilter,
        method: methodFilter,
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

  const handleApplySavedView = (view: SavedReportView<SavedPaymentFilters>) => {
    if (view.period.preset === 'custom') {
      setPeriodPreset('custom')
      setCustomFrom(view.period.from)
      setCustomTo(view.period.to)
    } else {
      setPeriodPreset(view.period.preset)
      setCustomFrom('')
      setCustomTo('')
    }
    setShowFilter(view.filters.show || 'open')
    setBucketFilter(view.filters.bucket || '')
    setMethodFilter(view.filters.method || '')
    setSearchInput(view.filters.search || '')
    setAppliedSearch(view.filters.search || '')
    if (view.columns && view.columns.length > 0) {
      updatePreferences({
        ...preferences,
        columns: view.columns,
        ...(view.sort ? { sort: view.sort } : {}),
      })
    } else if (view.sort) {
      updatePreferences({ ...preferences, sort: view.sort })
    }
    setPage(1)
    setActiveSavedId(view.id)
    setSavedMenuOpen(false)
  }

  const handleDeleteSavedView = (id: string) => {
    const nextList = savedViews.filter(v => v.id !== id)
    persistSavedViews(nextList)
    if (activeSavedId === id) setActiveSavedId(null)
  }

  const handleExportCsv = async (mode: 'summary' | 'detail') => {
    setExportError(null)
    setExporting(true)
    try {
      const params = buildQueryParams({ format: 'csv', export: mode })
      const response = await fetch(`/api/reporting/payments?${params.toString()}`, { cache: 'no-store' })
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
      anchor.download = `odeon-payments-${mode}-${payload?.period?.today || 'report'}.csv`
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

  const columns: DataTableColumn<PaymentsReportRow, PaymentsSortKey>[] = [
    {
      id: 'account',
      header: 'Account',
      width: 'minmax(200px, 1.5fr)',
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
          {row.students.map(student => (
            <div key={student.id} className={styles.memberRow}>
              <TablePersonName detail>{student.name}</TablePersonName>
            </div>
          ))}
        </div>
      ),
    },
    {
      id: 'outstanding',
      header: 'Outstanding',
      width: '120px',
      align: 'right',
      sortable: true,
      sortKey: 'outstanding',
      render: row => <span className={styles.tabular}>{formatMoney(row.totalOutstandingCents)}</span>,
    },
    {
      id: 'overdue',
      header: 'Overdue',
      width: '120px',
      align: 'right',
      sortable: true,
      sortKey: 'overdue',
      render: row => (
        <span
          className={styles.tabular}
          style={{
            fontWeight: typography.weightMedium,
            color: (row.overdueCents ?? 0) > 0 ? colors.error : colors.textSecondary,
          }}
        >
          {formatMoney(row.overdueCents)}
        </span>
      ),
    },
    {
      id: 'oldestDue',
      header: 'Oldest due',
      width: '130px',
      sortable: true,
      sortKey: 'oldestDue',
      render: row => (
        <span className={styles.tabular}>
          {row.oldestDue ? formatDateOnly(row.oldestDue) : row.hasUnknownDueDate ? 'Unavailable' : '—'}
        </span>
      ),
    },
    {
      id: 'lastPayment',
      header: 'Last payment',
      width: 'minmax(170px, 1.1fr)',
      render: row => (
        <span className={styles.tabular}>
          {row.lastSuccessfulPayment
            ? `${formatMoney(row.lastSuccessfulPayment.cents)} · ${formatDateOnly(row.lastSuccessfulPayment.date)}`
            : 'None'}
        </span>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      width: '110px',
      render: row => <Badge size="sm" variant={row.statusTone}>{row.status}</Badge>,
    },
    {
      id: 'failureReason',
      header: 'Failure reason',
      width: 'minmax(150px, 1fr)',
      render: row => (
        <span style={{ color: row.failureReason ? colors.text : colors.textMuted }}>
          {row.failureReason || '—'}
        </span>
      ),
    },
    {
      id: 'cardOnFile',
      header: 'Card on file',
      width: '140px',
      render: row => <span style={{ color: colors.textSecondary }}>{row.autopayLabel}</span>,
    },
  ]

  const activeSavedView = savedViews.find(v => v.id === activeSavedId)
  const summary = payload?.summary
  const kpiValues = payload?.kpiValues
  const pagination = payload?.pagination
  const unavailable = payload?.unavailable === true

  const handleSaveKpis = (next: CustomKpiCardConfig[]) => {
    const normalized = normalizeCustomKpiCards(next, PAYMENTS_KPI_CATALOG, PAYMENTS_DEFAULT_KPI_CARDS)
    setKpiConfigs(normalized)
    if (kpiStorageKey) {
      try {
        window.localStorage.setItem(kpiStorageKey, JSON.stringify(normalized))
      } catch { /* Session-only fallback. */ }
    }
  }

  const filterFieldOptions: KpiFilterFieldOption[] = useMemo(() => [
    {
      key: 'bucket',
      label: 'Overdue age',
      values: [
        { value: '1-30', label: '1–30 days' },
        { value: '31-60', label: '31–60 days' },
        { value: '61-90', label: '61–90 days' },
        { value: '91+', label: '91+ days' },
        { value: 'not-due', label: 'Not yet due' },
        { value: 'unknown', label: 'Missing due date' },
      ],
    },
    {
      key: 'autopayState',
      label: 'Card on file',
      values: [
        { value: 'active', label: 'Active' },
        { value: 'expired', label: 'Card expired' },
        { value: 'invalid', label: 'Card invalid' },
        { value: 'missing-required', label: 'Missing required card' },
        { value: 'not-required', label: 'No autopay required' },
      ],
    },
  ], [])

  const resolvedKpiCards: ResolvedKpiCard[] = useMemo(() => {
    const labelMap = new Map<string, string>()
    for (const field of filterFieldOptions) {
      for (const opt of field.values) {
        labelMap.set(`${field.key}:${opt.value}`, opt.label)
      }
    }
    return kpiConfigs.map(cfg => {
      const def = PAYMENTS_KPI_CATALOG.find(m => m.id === cfg.metricId)
      let rawVal: number | null = kpiValues && cfg.id in kpiValues ? (kpiValues[cfg.id] ?? null) : null
      if (rawVal === null && !cfg.filterKey && summary) {
        if (cfg.metricId === 'overdue') rawVal = summary.overdueCents
        else if (cfg.metricId === 'totalOutstanding') rawVal = summary.totalOutstandingCents
        else if (cfg.metricId === 'failedPayments') rawVal = summary.failedAccountCount
      }
      let subtext: string | null = cfg.filterKey && cfg.filterValue
        ? (labelMap.get(`${cfg.filterKey}:${cfg.filterValue}`) ?? cfg.filterValue)
        : null
      if (!subtext && cfg.metricId === 'failedPayments' && summary && summary.failedInvoiceCount > 0) {
        subtext = `${summary.failedInvoiceCount} unpaid ${summary.failedInvoiceCount === 1 ? 'invoice' : 'invoices'}`
      }
      const emphasis = def?.emphasis === 'error'
        ? ((rawVal ?? 0) > 0 ? 'error' : 'default')
        : def?.emphasis

      let onClick: (() => void) | undefined
      let active = false
      if (cfg.filterKey === 'bucket' && cfg.filterValue) {
        const targetBucket = cfg.filterValue as AgingBucketKey
        active = bucketFilter === targetBucket
        onClick = () => {
          setBucketFilter(current => current === targetBucket ? '' : targetBucket)
          setPage(1)
          setActiveSavedId(null)
        }
      } else if (!cfg.filterKey) {
        if (cfg.metricId === 'overdue' || cfg.metricId === 'overdueAccounts') {
          active = showFilter === 'overdue'
          onClick = () => {
            setShowFilter(current => current === 'overdue' ? 'open' : 'overdue')
            setPage(1)
            setActiveSavedId(null)
          }
        } else if (cfg.metricId === 'totalOutstanding' || cfg.metricId === 'openAccounts') {
          active = showFilter === 'open' && !bucketFilter
          onClick = () => {
            setShowFilter('open')
            setBucketFilter('')
            setPage(1)
            setActiveSavedId(null)
          }
        } else if (cfg.metricId === 'failedPayments') {
          active = showFilter === 'failed'
          onClick = () => {
            setShowFilter(current => current === 'failed' ? 'open' : 'failed')
            setPage(1)
            setActiveSavedId(null)
          }
        } else if (cfg.metricId === 'resolvedFailedPayments') {
          active = showFilter === 'resolved'
          onClick = () => {
            setShowFilter(current => current === 'resolved' ? 'open' : 'resolved')
            setPage(1)
            setActiveSavedId(null)
          }
        }
      }

      return {
        id: cfg.id,
        metricId: cfg.metricId,
        label: cfg.label,
        displayValue: formatKpiValue(rawVal, def?.format ?? 'count'),
        subtext,
        emphasis,
        active,
        onClick,
      }
    })
  }, [kpiConfigs, kpiValues, summary, filterFieldOptions, bucketFilter, showFilter])

  return (
    <PageContainer>
      <PageHeader
        breadcrumbs={[{ label: 'Reporting', href: '/dashboard/reporting/payments' }]}
        title="Payments"
        right={(
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>
            <AskReportingDrawer report="payments" params={buildQueryParams()} />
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
        <LoadingSkeleton label="Loading payments report">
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
            icon={<CreditCard />}
            title="Payments report unavailable"
            description="Connect school billing records to view unpaid balances and payment activity."
          />
        </DenseSectionPanel>
      ) : (
        <div style={{ display: 'grid', gap: spacing.xl, minWidth: 0 }}>
          <ReportKpiStrip
            cards={resolvedKpiCards}
            configs={kpiConfigs}
            defaults={PAYMENTS_DEFAULT_KPI_CARDS}
            presets={PAYMENTS_KPI_PRESETS}
            onSaveConfigs={handleSaveKpis}
          />

          {payload?.incompleteData && payload.incompleteData.length > 0 && (
            <Notice variant="warning">
              Incomplete data: {payload.incompleteData.join(' · ')}
            </Notice>
          )}

          <div style={{ minWidth: 0 }}>
            <RichDataTable<PaymentsReportRow, PaymentsSortKey>
              ariaLabel="Payments"
              preferenceSchema={REPORTING_PAYMENTS_TABLE_SCHEMA}
              preferenceState={preferenceState}
              rows={sortedRows}
              columns={columns}
              getRowKey={row => row.accountId}
              loading={loading}
              sort={sort}
              onSortChange={nextSort => {
                updatePreferences({ ...preferences, sort: nextSort })
              }}
              onRowClick={row => setSelectedRow(row)}
              activeRowKey={selectedRow?.accountId}
              emptyContent="No matching accounts"
              search={(
                <TableSearchControl
                  label="Search payments"
                  placeholder="Search account holders, students, or failure reasons"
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
                    setDraftShow(showFilter)
                    setDraftBucket(bucketFilter)
                    setDraftMethod(methodFilter)
                    setDraftFrom(customFrom)
                    setDraftTo(customTo)
                    setFilterDrawerOpen(true)
                  }}
                  onClear={() => {
                    setShowFilter('open')
                    setBucketFilter('')
                    setMethodFilter('')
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
                      setDraftShow(showFilter)
                      setDraftBucket(bucketFilter)
                      setDraftMethod(methodFilter)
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
                    {pagination?.totalRows ?? sortedRows.length}{' '}
                    {(pagination?.totalRows ?? sortedRows.length) === 1 ? 'account' : 'accounts'}
                    {summary && summary.overdueCents > 0 ? ` · ${formatMoney(summary.overdueCents)} overdue` : ''}
                  </TableResultCount>
                </div>
              )}
            />

            {pagination && pagination.totalRows > 0 && (
              <TablePagination
                ariaLabel="Payments pagination"
                page={pagination.page}
                pageCount={pagination.totalPages}
                onPageChange={nextPage => setPage(nextPage)}
                pageSize={pageSize}
                pageSizeOptions={[...REPORT_PAGE_SIZES]}
                itemLabel="accounts"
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
              label="Show"
              value={draftShow}
              onChange={event => setDraftShow(event.target.value as PaymentsQuickFilter)}
            >
              <option value="open">Open balances</option>
              <option value="overdue">Overdue only</option>
              <option value="failed">Unresolved failed payments</option>
              <option value="resolved">Resolved failed payments</option>
              <option value="all">All accounts</option>
            </Select>

            <Select
              label="Overdue age"
              value={draftBucket}
              onChange={event => setDraftBucket(event.target.value as AgingBucketKey | '')}
            >
              <option value="">Any age</option>
              <option value="1-30">1–30 days</option>
              <option value="31-60">31–60 days</option>
              <option value="61-90">61–90 days</option>
              <option value="91+">91+ days</option>
              <option value="not-due">Not yet due</option>
              <option value="unknown">Missing due date</option>
            </Select>

            <Select
              label="Payment method"
              value={draftMethod}
              onChange={event => setDraftMethod(event.target.value)}
            >
              <option value="">All methods</option>
              <option value="Credit Card">Credit Card</option>
              <option value="Cash">Cash</option>
              <option value="Check">Check</option>
            </Select>

            {periodPreset === 'custom' && (
              <>
                <Input
                  type="date"
                  label="From"
                  value={draftFrom}
                  onChange={event => setDraftFrom(event.target.value)}
                />
                <Input
                  type="date"
                  label="To"
                  value={draftTo}
                  onChange={event => setDraftTo(event.target.value)}
                />
              </>
            )}
          </FieldGrid>
        </div>
        <div className={styles.drawerFooter}>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setDraftShow('open')
              setDraftBucket('')
              setDraftMethod('')
              setShowFilter('open')
              setBucketFilter('')
              setMethodFilter('')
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
              setShowFilter(draftShow)
              setBucketFilter(draftBucket)
              setMethodFilter(draftMethod)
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

      {/* Read-only Account Detail SlidePanel */}
      <SlidePanel
        isOpen={Boolean(selectedRow)}
        onClose={() => setSelectedRow(null)}
        width="min(520px, 100vw)"
        ariaLabel={selectedRow ? selectedRow.holderName : 'Account'}
      >
        {selectedRow && (
          <>
            <SlidePanelHeader
              title={selectedRow.holderName}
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
              <DenseSectionPanel title="Account balance" headingLevel="h3">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.lg }}>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: (selectedRow.overdueCents ?? 0) > 0 ? colors.error : colors.textSecondary }}>
                      Overdue
                    </div>
                    <div className={styles.kpiValue}>{formatMoney(selectedRow.overdueCents)}</div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Total outstanding</div>
                    <div className={styles.kpiValue}>{formatMoney(selectedRow.totalOutstandingCents)}</div>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.md, marginTop: spacing.lg, paddingTop: spacing.md, borderTop: `1px solid ${colors.borderLight}` }}>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Card on file</div>
                    <div>{selectedRow.autopayLabel}</div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Students</div>
                    <div>{selectedRow.students.map(s => s.name).join(', ') || '—'}</div>
                  </div>
                </div>
              </DenseSectionPanel>

              <DenseSectionPanel title="Open invoices" headingLevel="h3">
                {selectedRow.openInvoices.length === 0 ? (
                  <div style={{ color: colors.textSecondary }}>No open invoices</div>
                ) : (
                  <div>
                    {selectedRow.openInvoices.map(inv => {
                      const contactHref = selectedRow.holderPersonId
                        ? `/dashboard/contacts?contact=${encodeURIComponent(selectedRow.holderPersonId)}`
                        : selectedRow.accountId
                          ? `/dashboard/contacts?account=${encodeURIComponent(selectedRow.accountId)}`
                          : '/dashboard/contacts'
                      const matchingPayments = selectedRow.recentTransactions
                        .filter(tx => tx.invoiceId === inv.id)
                        .map(tx => ({
                          id: tx.id,
                          date: tx.date,
                          method: tx.method,
                          status: tx.status,
                          payer: tx.payer,
                          failureReason: tx.failureReason,
                          amountCents: tx.cents,
                        }))
                      return (
                        <ButtonBase
                          key={inv.id}
                          type="button"
                          className={styles.listRow}
                          aria-label={`View invoice ${inv.reference}`}
                          style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                          onClick={() => setSelectedInvoice({
                            reference: inv.reference,
                            status: inv.daysOverdue !== null && inv.daysOverdue > 0 ? 'Overdue' : inv.status,
                            holderName: selectedRow.holderName,
                            contactHref,
                            studentName: inv.studentName || (selectedRow.students.length === 1 ? selectedRow.students[0].name : null),
                            dueDate: inv.due,
                            lines: [{
                              id: inv.id,
                              description: inv.description,
                              amountCents: inv.totalCents,
                            }],
                            totalCents: inv.totalCents,
                            paidCents: inv.paidCents,
                            remainingCents: inv.remainingCents,
                            payments: matchingPayments,
                          })}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: typography.weightSemibold, color: colors.text }}>{inv.description}</div>
                            <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                              <span style={{ color: colors.link, fontWeight: typography.weightMedium }}>{inv.reference}</span>
                              {' · '}Due {inv.due ? formatDateOnly(inv.due) : 'Unavailable'}
                            </div>
                          </div>
                          <div className={styles.tabular} style={{ textAlign: 'right', flexShrink: 0 }}>
                            <div style={{ fontWeight: typography.weightSemibold, color: colors.text }}>{formatMoney(inv.remainingCents)}</div>
                            {inv.paidCents > 0 ? (
                              <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                                {formatMoney(inv.paidCents)} paid
                              </div>
                            ) : (
                              <div style={{ fontSize: typography.sizeSm, color: colors.link }}>
                                View invoice
                              </div>
                            )}
                          </div>
                        </ButtonBase>
                      )
                    })}
                  </div>
                )}
              </DenseSectionPanel>

              <DenseSectionPanel title="Recent payments" headingLevel="h3">
                {selectedRow.recentTransactions.length === 0 ? (
                  <div style={{ color: colors.textSecondary }}>No payments recorded</div>
                ) : (
                  <div>
                    {selectedRow.recentTransactions.map(tx => (
                      <div key={tx.id} className={styles.listRow}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: typography.weightMedium }}>{tx.method}</span>
                            <Badge
                              size="sm"
                              variant={tx.status === 'Failed' ? 'error' : tx.status === 'Successful' || tx.status === 'Recorded' ? 'success' : 'neutral'}
                            >
                              {tx.status}
                            </Badge>
                          </div>
                          <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                            {formatDateOnly(tx.date)}
                            {tx.payer ? ` · ${tx.payer}` : ''}
                            {tx.failureReason ? ` · ${tx.failureReason}` : ''}
                          </div>
                        </div>
                        <div className={styles.tabular} style={{ fontWeight: typography.weightMedium, flexShrink: 0 }}>
                          {formatMoney(tx.cents)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </DenseSectionPanel>
            </div>
          </>
        )}
      </SlidePanel>

      <ReportingInvoiceModal
        invoice={selectedInvoice}
        onClose={() => setSelectedInvoice(null)}
      />

      {/* Save View Modal */}
      <Modal
        isOpen={saveModalOpen}
        onClose={() => setSaveModalOpen(false)}
        size="sm"
        layout="content"
        ariaLabel="Save view"
      >
        <ModalHeader title="Save view" onClose={() => setSaveModalOpen(false)} />
        <ModalBody>
          <Input
            label="Name"
            placeholder="Monday overdue check"
            value={saveViewName}
            onChange={event => setSaveViewName(event.target.value)}
          />
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="ghost" onClick={() => setSaveModalOpen(false)}>Cancel</Button>
          <Button type="button" variant="primary" disabled={!saveViewName.trim()} onClick={handleSaveView}>Save</Button>
        </ModalFooter>
      </Modal>
    </PageContainer>
  )
}

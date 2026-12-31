'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, Bookmark, ChevronDown, Trash2 } from 'lucide-react'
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
  REPORT_COMPARISON_OPTIONS,
  REPORT_PAGE_SIZES,
  REPORT_PERIOD_OPTIONS,
  savedReportViewsStorageKey,
  type ReportComparisonMode,
  type ReportPeriodPreset,
  type ReportPeriodSpec,
  type ResolvedComparisonPeriod,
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
  INCOME_DEFAULT_KPI_CARDS,
  INCOME_KPI_CATALOG,
  INCOME_KPI_PRESETS,
  type DepositStatus,
  type IncomeBreakdownRow,
  type IncomeCategory,
  type IncomeComparisonMetric,
  type IncomeGroupSortKey,
  type IncomeReportSummary,
  type IncomeTransactionRow,
  type IncomeTxSortKey,
  type IncomeViewMode,
} from '@/lib/reporting-income'
import {
  REPORTING_INCOME_GROUP_TABLE_SCHEMA,
  REPORTING_INCOME_TX_TABLE_SCHEMA,
} from '@/lib/reporting-income-preferences'
import { AskReportingDrawer } from './AskReportingDrawer'
import { ProgramContributionSection } from './ProgramContributionSection'
import { ReportKpiStrip } from './ReportKpiStrip'
import { ReportingInvoiceModal, type ReportingInvoiceModalData } from './ReportingInvoiceModal'
import TuitionReportView from './TuitionReportView'
import styles from './PaymentsReportView.module.css'

type IncomeScreenView = IncomeViewMode | 'tuition' | 'contribution'

type IncomeReportViewProps = {
  initialView?: IncomeScreenView
}

type SavedIncomeFilters = {
  view: IncomeViewMode
  compare: ReportComparisonMode
  compareFrom: string
  compareTo: string
  method: string
  category: IncomeCategory | ''
  depositStatus: DepositStatus | ''
  instructor: string
  tag: string
  search: string
}

type IncomeApiPayload = {
  unavailable?: boolean
  error?: string
  period?: ResolvedReportPeriod
  comparison?: ResolvedComparisonPeriod | null
  summary?: IncomeReportSummary
  kpiValues?: Record<string, number | null>
  incompleteData?: string[]
  availableMethods?: string[]
  availableInstructors?: string[]
  availableTags?: string[]
  pagination?: {
    page: number
    pageSize: number
    totalRows: number
    totalPages: number
  }
  transactions?: IncomeTransactionRow[]
  breakdown?: IncomeBreakdownRow[]
}

const REPORT_ID = 'income'
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

function formatMoney(cents: number | null): string {
  if (cents === null || !Number.isFinite(cents)) return 'Unavailable'
  return usd.format(cents / 100)
}

function formatSignedMoney(cents: number | null): string {
  if (cents === null || !Number.isFinite(cents)) return 'Unavailable'
  const sign = cents > 0 ? '+' : ''
  return `${sign}${usd.format(cents / 100)}`
}

function formatDateOnly(isoDay: string | null): string {
  if (!isoDay) return '—'
  const parsed = new Date(`${isoDay}T12:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return isoDay
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

function formatDeltaSummary(metric: IncomeComparisonMetric | undefined, comparisonLabel: string | undefined): string | null {
  if (!metric || metric.deltaCents === null || !comparisonLabel) return null
  const amount = formatSignedMoney(metric.deltaCents)
  if (metric.deltaPercent !== null) {
    const pctSign = metric.deltaPercent > 0 ? '+' : ''
    return `${amount} (${pctSign}${metric.deltaPercent}%) vs ${comparisonLabel.toLowerCase()}`
  }
  return `${amount} vs ${comparisonLabel.toLowerCase()}`
}

export default function IncomeReportView({ initialView = 'transactions' }: IncomeReportViewProps = {}) {
  const txPrefState = useTablePreferences(REPORTING_INCOME_TX_TABLE_SCHEMA)
  const groupPrefState = useTablePreferences(REPORTING_INCOME_GROUP_TABLE_SCHEMA)

  const [screenView, setScreenView] = useState<IncomeScreenView>(initialView)
  const viewMode: IncomeViewMode = screenView === 'tuition' || screenView === 'contribution'
    ? 'transactions'
    : screenView
  const setViewMode = (next: IncomeViewMode) => setScreenView(next)
  const [periodPreset, setPeriodPreset] = useState<ReportPeriodPreset>('last-30-days')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [compareMode, setCompareMode] = useState<ReportComparisonMode>('previous-period')
  const [compareFrom, setCompareFrom] = useState('')
  const [compareTo, setCompareTo] = useState('')
  const [methodFilter, setMethodFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<IncomeCategory | ''>('')
  const [depositStatusFilter, setDepositStatusFilter] = useState<DepositStatus | ''>('')
  const [instructorFilter, setInstructorFilter] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(1)

  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false)
  const [draftCompare, setDraftCompare] = useState<ReportComparisonMode>('previous-period')
  const [draftCompareFrom, setDraftCompareFrom] = useState('')
  const [draftCompareTo, setDraftCompareTo] = useState('')
  const [draftMethod, setDraftMethod] = useState('')
  const [draftCategory, setDraftCategory] = useState<IncomeCategory | ''>('')
  const [draftDepositStatus, setDraftDepositStatus] = useState<DepositStatus | ''>('')
  const [draftInstructor, setDraftInstructor] = useState('')
  const [draftTag, setDraftTag] = useState('')
  const [draftFrom, setDraftFrom] = useState('')
  const [draftTo, setDraftTo] = useState('')

  const [kpiConfigs, setKpiConfigs] = useState<CustomKpiCardConfig[]>(INCOME_DEFAULT_KPI_CARDS)
  const [kpiStorageKey, setKpiStorageKey] = useState<string | null>(null)

  const [savedViews, setSavedViews] = useState<SavedReportView<SavedIncomeFilters>[]>([])
  const [savedStorageKey, setSavedStorageKey] = useState<string | null>(null)
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null)
  const [savedMenuOpen, setSavedMenuOpen] = useState(false)
  const [saveModalOpen, setSaveModalOpen] = useState(false)
  const [saveViewName, setSaveViewName] = useState('')

  const [selectedTx, setSelectedTx] = useState<IncomeTransactionRow | null>(null)
  const [selectedGroup, setSelectedGroup] = useState<IncomeBreakdownRow | null>(null)
  const [selectedInvoice, setSelectedInvoice] = useState<ReportingInvoiceModalData | null>(null)
  const [loading, setLoading] = useState(true)
  const [payload, setPayload] = useState<IncomeApiPayload | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const savedMenuRef = useRef<HTMLDivElement>(null)

  const activePrefState = viewMode === 'transactions' ? txPrefState : groupPrefState
  const pageSize = activePrefState.preferences.pageSize ?? 50
  const txSort: DataTableSort<IncomeTxSortKey> = {
    key: (txPrefState.preferences.sort?.key as IncomeTxSortKey) || 'postedDate',
    direction: txPrefState.preferences.sort?.direction || 'desc',
  }
  const groupSort: DataTableSort<IncomeGroupSortKey> = {
    key: (groupPrefState.preferences.sort?.key as IncomeGroupSortKey) || 'netCollected',
    direction: groupPrefState.preferences.sort?.direction || 'desc',
  }
  const kpiParamString = useMemo(() => JSON.stringify(kpiConfigs), [kpiConfigs])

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
            const allowedCols = [
              ...REPORTING_INCOME_TX_TABLE_SCHEMA.columnIds,
              ...REPORTING_INCOME_GROUP_TABLE_SCHEMA.columnIds,
            ]
            setSavedViews(normalizeSavedReportViews<SavedIncomeFilters>(JSON.parse(raw), REPORT_ID, allowedCols))
          }
          const rawKpis = window.localStorage.getItem(cardsKey)
          if (rawKpis) {
            setKpiConfigs(normalizeCustomKpiCards(JSON.parse(rawKpis), INCOME_KPI_CATALOG, INCOME_DEFAULT_KPI_CARDS))
          }
        } catch { /* Ignore malformed local storage. */ }
      })
      .catch(() => { /* Session-only saved views fallback. */ })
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

  const txSortKey = txSort.key
  const txSortDir = txSort.direction
  const groupSortKey = groupSort.key
  const groupSortDir = groupSort.direction

  const buildQueryParams = useCallback((extra?: Record<string, string>) => {
    const tenantId = getActiveTenantId()
    const sortBy = viewMode === 'transactions' ? txSortKey : groupSortKey
    const sortDir = viewMode === 'transactions' ? txSortDir : groupSortDir
    const params = new URLSearchParams({
      tenant: tenantId,
      period: periodPreset,
      compare: compareMode,
      view: viewMode,
      page: String(page),
      pageSize: String(pageSize),
      sortBy,
      sortDir,
      kpis: kpiParamString,
    })
    if (periodPreset === 'custom' && customFrom && customTo) {
      params.set('from', customFrom)
      params.set('to', customTo)
    }
    if (compareMode === 'custom' && compareFrom && compareTo) {
      params.set('compareFrom', compareFrom)
      params.set('compareTo', compareTo)
    }
    if (methodFilter) params.set('method', methodFilter)
    if (categoryFilter) params.set('category', categoryFilter)
    if (depositStatusFilter) params.set('depositStatus', depositStatusFilter)
    if (instructorFilter) params.set('instructor', instructorFilter)
    if (tagFilter) params.set('tag', tagFilter)
    if (appliedSearch) params.set('search', appliedSearch)
    if (extra) {
      for (const [k, v] of Object.entries(extra)) params.set(k, v)
    }
    return params
  }, [
    viewMode,
    periodPreset,
    customFrom,
    customTo,
    compareMode,
    compareFrom,
    compareTo,
    methodFilter,
    categoryFilter,
    depositStatusFilter,
    instructorFilter,
    tagFilter,
    appliedSearch,
    page,
    pageSize,
    txSortKey,
    txSortDir,
    groupSortKey,
    groupSortDir,
    kpiParamString,
  ])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const qView = new URLSearchParams(window.location.search).get('view')
    if (
      qView === 'transactions'
      || qView === 'service'
      || qView === 'instructor'
      || qView === 'method'
      || qView === 'tuition'
      || qView === 'contribution'
    ) {
      setScreenView(qView)
    }
  }, [])

  useEffect(() => {
    if (screenView === 'tuition' || screenView === 'contribution') return
    if (periodPreset === 'custom' && (!customFrom || !customTo || customFrom > customTo)) return
    if (compareMode === 'custom' && (!compareFrom || !compareTo || compareFrom > compareTo)) return
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setErrorMessage(null)

    const params = buildQueryParams()
    void fetch(`/api/reporting/income?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async response => {
        const data = await response.json() as IncomeApiPayload
        if (cancelled) return
        if (!response.ok) {
          setPayload(null)
          setErrorMessage(data.error || 'Could not load income report.')
          return
        }
        setPayload(data)
      })
      .catch(err => {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return
        setPayload(null)
        setErrorMessage('Could not load income report.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [buildQueryParams, screenView, periodPreset, customFrom, customTo, compareMode, compareFrom, compareTo])

  const appliedFilterCount =
    (compareMode !== 'previous-period' ? 1 : 0) +
    (methodFilter ? 1 : 0) +
    (categoryFilter ? 1 : 0) +
    (depositStatusFilter ? 1 : 0) +
    (instructorFilter ? 1 : 0) +
    (tagFilter ? 1 : 0)

  const transactions = useMemo(() => payload?.transactions ?? [], [payload?.transactions])
  const breakdown = useMemo(() => payload?.breakdown ?? [], [payload?.breakdown])

  const persistSavedViews = (next: SavedReportView<SavedIncomeFilters>[]) => {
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
    const nextView: SavedReportView<SavedIncomeFilters> = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `view-${Date.now()}`,
      name: trimmed.slice(0, 80),
      reportId: REPORT_ID,
      period: periodSpec,
      groupBy: viewMode,
      filters: {
        view: viewMode,
        compare: compareMode,
        compareFrom,
        compareTo,
        method: methodFilter,
        category: categoryFilter,
        depositStatus: depositStatusFilter,
        instructor: instructorFilter,
        tag: tagFilter,
        search: appliedSearch,
      },
      sort: viewMode === 'transactions' ? txSort : groupSort,
      columns: activePrefState.preferences.columns,
      updatedAt: new Date().toISOString(),
    }
    const nextList = [nextView, ...savedViews.filter(v => v.name.toLowerCase() !== trimmed.toLowerCase())].slice(0, 50)
    persistSavedViews(nextList)
    setActiveSavedId(nextView.id)
    setSaveViewName('')
    setSaveModalOpen(false)
  }

  const handleApplySavedView = (view: SavedReportView<SavedIncomeFilters>) => {
    if (view.period.preset === 'custom') {
      setPeriodPreset('custom')
      setCustomFrom(view.period.from)
      setCustomTo(view.period.to)
    } else {
      setPeriodPreset(view.period.preset)
      setCustomFrom('')
      setCustomTo('')
    }
    const nextViewMode = (view.groupBy as IncomeViewMode) || view.filters.view || 'transactions'
    setViewMode(nextViewMode)
    setCompareMode(view.filters.compare || 'previous-period')
    setCompareFrom(view.filters.compareFrom || '')
    setCompareTo(view.filters.compareTo || '')
    setMethodFilter(view.filters.method || '')
    setCategoryFilter(view.filters.category || '')
    setDepositStatusFilter(view.filters.depositStatus || '')
    setInstructorFilter(view.filters.instructor || '')
    setTagFilter(view.filters.tag || '')
    setSearchInput(view.filters.search || '')
    setAppliedSearch(view.filters.search || '')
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
      const response = await fetch(`/api/reporting/income?${params.toString()}`, { cache: 'no-store' })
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
      anchor.download = `odeon-income-${mode}-${payload?.period?.today || 'report'}.csv`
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

  const txColumns: DataTableColumn<IncomeTransactionRow, IncomeTxSortKey>[] = [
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
          {row.students.map(student => (
            <div key={student.id} className={styles.memberRow}>
              <TablePersonName detail>{student.name}</TablePersonName>
            </div>
          ))}
        </div>
      ),
    },
    {
      id: 'offering',
      header: 'Service',
      width: 'minmax(160px, 1.1fr)',
      render: row => <span style={{ color: colors.text }}>{row.offeringName}</span>,
    },
    {
      id: 'postedDate',
      header: 'Posted',
      width: '125px',
      sortable: true,
      sortKey: 'postedDate',
      render: row => <span className={styles.tabular}>{formatDateOnly(row.postedDate)}</span>,
    },
    {
      id: 'method',
      header: 'Method',
      width: '125px',
      render: row => <span>{row.method}</span>,
    },
    {
      id: 'amount',
      header: 'Amount',
      width: '120px',
      align: 'right',
      sortable: true,
      sortKey: 'amount',
      render: row => (
        <span
          className={styles.tabular}
          style={{
            fontWeight: typography.weightMedium,
            color: row.amountCents < 0 ? colors.error : colors.text,
          }}
        >
          {formatMoney(row.amountCents)}
        </span>
      ),
    },
    {
      id: 'depositStatus',
      header: 'Deposit status',
      width: '140px',
      render: row => <Badge size="sm" variant={row.depositStatusTone}>{row.depositStatusLabel}</Badge>,
    },
    {
      id: 'fundedDate',
      header: 'Deposited to bank',
      width: '140px',
      sortable: true,
      sortKey: 'fundedDate',
      render: row => (
        <span className={styles.tabular} style={{ color: row.fundedDate ? colors.text : colors.textSecondary }}>
          {row.fundedDate
            ? formatDateOnly(row.fundedDate)
            : row.depositStatus === 'unconfirmed'
              ? 'Unavailable'
              : '—'}
        </span>
      ),
    },
    {
      id: 'processingFee',
      header: 'Processing fee',
      width: '125px',
      align: 'right',
      render: row => (
        <span className={styles.tabular} style={{ color: colors.textSecondary }}>
          {row.processingFeeCents !== null ? formatMoney(row.processingFeeCents) : '—'}
        </span>
      ),
    },
    {
      id: 'invoice',
      header: 'Invoice',
      width: '140px',
      render: row => <span style={{ color: colors.textSecondary }}>{row.invoiceReference || 'Unmatched'}</span>,
    },
    {
      id: 'sourceId',
      header: 'Source ID',
      width: '140px',
      render: row => <span className={styles.tabular} style={{ color: colors.textSecondary }}>{row.sourceId}</span>,
    },
  ]

  const groupHeaderLabel = viewMode === 'instructor' ? 'Instructor' : viewMode === 'method' ? 'Method' : 'Service'

  const groupColumns: DataTableColumn<IncomeBreakdownRow, IncomeGroupSortKey>[] = [
    {
      id: 'label',
      header: groupHeaderLabel,
      width: 'minmax(210px, 1.5fr)',
      sortable: true,
      sortKey: 'label',
      render: row => (
        <div className={styles.memberRow}>
          <span style={{ fontWeight: typography.weightSemibold }}>{row.label}</span>
          {row.categoryLabel && row.categoryLabel !== row.label && (
            <Badge size="sm" variant={row.category === 'unallocated' ? 'warning' : 'neutral'}>
              {row.categoryLabel}
            </Badge>
          )}
        </div>
      ),
    },
    {
      id: 'grossReceipts',
      header: 'Receipts',
      width: '125px',
      align: 'right',
      sortable: true,
      sortKey: 'grossReceipts',
      render: row => <span className={styles.tabular}>{formatMoney(row.grossReceiptsCents)}</span>,
    },
    {
      id: 'refunds',
      header: 'Refunds',
      width: '115px',
      align: 'right',
      render: row => (
        <span className={styles.tabular} style={{ color: row.refundsAndReversalsCents > 0 ? colors.error : colors.textSecondary }}>
          {row.refundsAndReversalsCents > 0 ? formatMoney(-row.refundsAndReversalsCents) : '—'}
        </span>
      ),
    },
    {
      id: 'netCollected',
      header: 'Net collected',
      width: '130px',
      align: 'right',
      sortable: true,
      sortKey: 'netCollected',
      render: row => (
        <span className={styles.tabular} style={{ fontWeight: typography.weightSemibold }}>
          {formatMoney(row.netCollectedCents)}
        </span>
      ),
    },
    {
      id: 'change',
      header: 'Change',
      width: '160px',
      align: 'right',
      sortable: true,
      sortKey: 'change',
      render: row => (
        <span
          className={styles.tabular}
          style={{
            color: row.deltaCents === null
              ? colors.textSecondary
              : row.deltaCents > 0
                ? colors.success
                : row.deltaCents < 0
                  ? colors.error
                  : colors.textSecondary,
          }}
        >
          {row.deltaCents === null
            ? '—'
            : row.deltaPercent !== null
              ? `${formatSignedMoney(row.deltaCents)} (${row.deltaPercent > 0 ? '+' : ''}${row.deltaPercent}%)`
              : formatSignedMoney(row.deltaCents)}
        </span>
      ),
    },
    {
      id: 'share',
      header: 'Share',
      width: '90px',
      align: 'right',
      render: row => (
        <span className={styles.tabular} style={{ color: colors.textSecondary }}>
          {row.sharePercent !== null ? `${row.sharePercent}%` : '—'}
        </span>
      ),
    },
    {
      id: 'transactionCount',
      header: 'Payments',
      width: '95px',
      align: 'right',
      render: row => <span className={styles.tabular}>{row.transactionCount}</span>,
    },
  ]

  const activeSavedView = savedViews.find(v => v.id === activeSavedId)
  const summary = payload?.summary
  const kpiValues = payload?.kpiValues
  const pagination = payload?.pagination
  const unavailable = payload?.unavailable === true
  const netDeltaText = formatDeltaSummary(summary?.netCollected, payload?.comparison?.label)
  const invoicedDeltaText = formatDeltaSummary(summary?.invoiced, payload?.comparison?.label)

  const handleSaveKpis = (next: CustomKpiCardConfig[]) => {
    const normalized = normalizeCustomKpiCards(next, INCOME_KPI_CATALOG, INCOME_DEFAULT_KPI_CARDS)
    setKpiConfigs(normalized)
    if (kpiStorageKey) {
      try {
        window.localStorage.setItem(kpiStorageKey, JSON.stringify(normalized))
      } catch { /* Session-only fallback. */ }
    }
  }

  const filterFieldOptions: KpiFilterFieldOption[] = useMemo(() => [
    {
      key: 'category',
      label: 'Category',
      values: [
        { value: 'tuition', label: 'Tuition' },
        { value: 'booking', label: 'Studio & bookings' },
        { value: 'service_order', label: 'Service orders' },
        { value: 'retail', label: 'Retail & materials' },
        { value: 'unallocated', label: 'Unallocated' },
      ],
    },
    {
      key: 'method',
      label: 'Payment method',
      values: (payload?.availableMethods ?? []).map(v => ({ value: v, label: v })),
    },
    {
      key: 'instructor',
      label: 'Instructor',
      values: (payload?.availableInstructors ?? []).map(v => ({ value: v, label: v })),
    },
    {
      key: 'depositStatus',
      label: 'Deposit status',
      values: [
        { value: 'funded', label: 'Funded' },
        { value: 'recorded_cash', label: 'Recorded cash' },
        { value: 'recorded_check', label: 'Recorded check' },
        { value: 'unconfirmed', label: 'Unconfirmed' },
        { value: 'reversed', label: 'Reversed' },
        { value: 'unmatched', label: 'Unmatched' },
      ],
    },
  ], [payload?.availableMethods, payload?.availableInstructors])

  const resolvedKpiCards: ResolvedKpiCard[] = useMemo(() => {
    const labelMap = new Map<string, string>()
    for (const field of filterFieldOptions) {
      for (const opt of field.values) {
        labelMap.set(`${field.key}:${opt.value}`, opt.label)
      }
    }
    return kpiConfigs.map(cfg => {
      const def = INCOME_KPI_CATALOG.find(m => m.id === cfg.metricId)
      let rawVal: number | null = kpiValues && cfg.id in kpiValues ? (kpiValues[cfg.id] ?? null) : null
      if (rawVal === null && !cfg.filterKey && summary) {
        if (cfg.metricId === 'netCollected') rawVal = summary.netCollected.currentCents
        else if (cfg.metricId === 'invoiced') rawVal = summary.invoiced.currentCents
        else if (cfg.metricId === 'fundedToBank') rawVal = summary.fundedToBank.cents
      }

      let subtext: string | null = null
      if (cfg.filterKey && cfg.filterValue) {
        subtext = labelMap.get(`${cfg.filterKey}:${cfg.filterValue}`) ?? cfg.filterValue
      } else if (cfg.metricId === 'netCollected') {
        subtext = netDeltaText
      } else if (cfg.metricId === 'invoiced') {
        subtext = invoicedDeltaText
      } else if (cfg.metricId === 'fundedToBank' && summary && summary.fundedToBank.recordedCashCheckCents > 0) {
        subtext = `${formatMoney(summary.fundedToBank.recordedCashCheckCents)} recorded cash & check`
      }

      const emphasis = def?.emphasis === 'error'
        ? ((rawVal ?? 0) > 0 ? 'error' : 'default')
        : def?.emphasis

      let onClick: (() => void) | undefined
      let active = false
      if (cfg.filterKey === 'category' && cfg.filterValue) {
        const target = cfg.filterValue as IncomeCategory
        active = categoryFilter === target
        onClick = () => {
          setCategoryFilter(current => current === target ? '' : target)
          setPage(1)
          setActiveSavedId(null)
        }
      } else if (cfg.filterKey === 'method' && cfg.filterValue) {
        const target = cfg.filterValue
        active = methodFilter === target
        onClick = () => {
          setMethodFilter(current => current === target ? '' : target)
          setPage(1)
          setActiveSavedId(null)
        }
      } else if (cfg.filterKey === 'instructor' && cfg.filterValue) {
        const target = cfg.filterValue
        active = instructorFilter === target
        onClick = () => {
          setInstructorFilter(current => current === target ? '' : target)
          setPage(1)
          setActiveSavedId(null)
        }
      } else if (cfg.filterKey === 'depositStatus' && cfg.filterValue) {
        const target = cfg.filterValue as DepositStatus
        active = depositStatusFilter === target
        onClick = () => {
          setViewMode('transactions')
          setDepositStatusFilter(current => current === target ? '' : target)
          setPage(1)
          setActiveSavedId(null)
        }
      } else if (!cfg.filterKey) {
        if (cfg.metricId === 'netCollected') {
          active = depositStatusFilter === ''
          onClick = () => {
            setDepositStatusFilter('')
            setPage(1)
            setActiveSavedId(null)
          }
        } else if (cfg.metricId === 'fundedToBank') {
          active = depositStatusFilter === 'funded'
          onClick = () => {
            setViewMode('transactions')
            setDepositStatusFilter(current => current === 'funded' ? '' : 'funded')
            setPage(1)
            setActiveSavedId(null)
          }
        } else if (cfg.metricId === 'unallocatedNet') {
          active = categoryFilter === 'unallocated'
          onClick = () => {
            setCategoryFilter(current => current === 'unallocated' ? '' : 'unallocated')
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
  }, [
    kpiConfigs,
    kpiValues,
    summary,
    filterFieldOptions,
    netDeltaText,
    invoicedDeltaText,
    categoryFilter,
    methodFilter,
    instructorFilter,
    depositStatusFilter,
  ])

  const incomeViewSelect = (
    <Select
      controlSize="toolbar"
      aria-label="View"
      fullWidth={false}
      value={screenView}
      onChange={event => {
        setScreenView(event.target.value as IncomeScreenView)
        setPage(1)
        setActiveSavedId(null)
      }}
    >
      <option value="transactions">Payments &amp; deposits</option>
      <option value="service">By service</option>
      <option value="instructor">By instructor</option>
      <option value="method">By payment method</option>
      <option value="tuition">Recurring tuition</option>
      <option value="contribution">Estimated contribution</option>
    </Select>
  )

  const sharedToolbar = (
    <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
      {incomeViewSelect}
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
            setDraftCompare(compareMode)
            setDraftCompareFrom(compareFrom)
            setDraftCompareTo(compareTo)
            setDraftMethod(methodFilter)
            setDraftCategory(categoryFilter)
            setDraftDepositStatus(depositStatusFilter)
            setDraftInstructor(instructorFilter)
            setDraftTag(tagFilter)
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
  )

  const sharedPreferenceActions = [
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
  ]

  const openFilterDrawer = () => {
    setDraftCompare(compareMode)
    setDraftCompareFrom(compareFrom)
    setDraftCompareTo(compareTo)
    setDraftMethod(methodFilter)
    setDraftCategory(categoryFilter)
    setDraftDepositStatus(depositStatusFilter)
    setDraftInstructor(instructorFilter)
    setDraftTag(tagFilter)
    setDraftFrom(customFrom)
    setDraftTo(customTo)
    setFilterDrawerOpen(true)
  }

  const clearAllFilters = () => {
    setCompareMode('previous-period')
    setCompareFrom('')
    setCompareTo('')
    setMethodFilter('')
    setCategoryFilter('')
    setDepositStatusFilter('')
    setInstructorFilter('')
    setTagFilter('')
    setPage(1)
    setActiveSavedId(null)
  }

  return (
    <PageContainer>
      <PageHeader
        breadcrumbs={[{ label: 'Reporting', href: '/dashboard/reporting/payments' }]}
        title="Income"
        right={(
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>
            <AskReportingDrawer report="income" params={buildQueryParams()} />
            {screenView !== 'tuition' && screenView !== 'contribution' && (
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
            )}
          </div>
        )}
      />

      {exportError && (
        <div style={{ marginBottom: spacing.lg }}>
          <Notice variant="error">{exportError}</Notice>
        </div>
      )}

      {screenView === 'tuition' ? (
        <TuitionReportView embedded viewSwitcher={incomeViewSelect} />
      ) : screenView === 'contribution' ? (
        <ProgramContributionSection
          periodPreset={periodPreset}
          customFrom={customFrom}
          customTo={customTo}
          onPeriodPresetChange={next => {
            setPeriodPreset(next)
            setPage(1)
            setActiveSavedId(null)
          }}
          onSwitchToTuition={() => setScreenView('tuition')}
          onOpenCustomDates={openFilterDrawer}
          viewSwitcher={incomeViewSelect}
        />
      ) : loading && !payload ? (
        <LoadingSkeleton label="Loading income report">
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
            icon={<BarChart3 />}
            title="Income reporting is unavailable"
            description="Billing records for this school are currently under review."
          />
        </DenseSectionPanel>
      ) : (
        <div style={{ display: 'grid', gap: spacing.xl, minWidth: 0 }}>
          <ReportKpiStrip
            cards={resolvedKpiCards}
            configs={kpiConfigs}
            defaults={INCOME_DEFAULT_KPI_CARDS}
            presets={INCOME_KPI_PRESETS}
            onSaveConfigs={handleSaveKpis}
          />

          <div style={{ minWidth: 0 }}>
            {viewMode === 'transactions' ? (
              <RichDataTable<IncomeTransactionRow, IncomeTxSortKey>
                ariaLabel="Payments and deposits"
                preferenceSchema={REPORTING_INCOME_TX_TABLE_SCHEMA}
                preferenceState={txPrefState}
                rows={transactions}
                columns={txColumns}
                getRowKey={row => row.id}
                loading={loading}
                sort={txSort}
                onSortChange={nextSort => {
                  txPrefState.updatePreferences({ ...txPrefState.preferences, sort: nextSort })
                  setPage(1)
                }}
                onRowClick={row => {
                  setSelectedGroup(null)
                  setSelectedTx(row)
                }}
                activeRowKey={selectedTx?.id}
                emptyContent="No matching payments"
                search={(
                  <TableSearchControl
                    label="Search income"
                    placeholder="Search accounts, offerings, invoices, or source IDs"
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
                    onClick={openFilterDrawer}
                    onClear={clearAllFilters}
                  />
                )}
                displayToolbar={sharedToolbar}
                preferenceActions={sharedPreferenceActions}
                beforeTable={(
                  <div style={{ marginBottom: spacing.sm }}>
                    <TableResultCount>
                      {pagination?.totalRows ?? transactions.length}{' '}
                      {(pagination?.totalRows ?? transactions.length) === 1 ? 'payment' : 'payments'}
                      {summary && summary.processorFeesCents !== null && summary.processorFeesCents > 0
                        ? ` · ${formatMoney(summary.processorFeesCents)} processing fees`
                        : ''}
                      {summary && summary.excludedAttemptCount > 0
                        ? ` · ${summary.excludedAttemptCount} failed or pending excluded`
                        : ''}
                    </TableResultCount>
                  </div>
                )}
              />
            ) : (
              <RichDataTable<IncomeBreakdownRow, IncomeGroupSortKey>
                ariaLabel={`Income by ${groupHeaderLabel.toLowerCase()}`}
                preferenceSchema={REPORTING_INCOME_GROUP_TABLE_SCHEMA}
                preferenceState={groupPrefState}
                rows={breakdown}
                columns={groupColumns}
                getRowKey={row => row.key}
                loading={loading}
                sort={groupSort}
                onSortChange={nextSort => {
                  groupPrefState.updatePreferences({ ...groupPrefState.preferences, sort: nextSort })
                  setPage(1)
                }}
                onRowClick={row => {
                  setSelectedTx(null)
                  setSelectedGroup(row)
                }}
                activeRowKey={selectedGroup?.key}
                emptyContent="No matching collections"
                search={(
                  <TableSearchControl
                    label="Search income"
                    placeholder="Search offerings, instructors, or accounts"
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
                    onClick={openFilterDrawer}
                    onClear={clearAllFilters}
                  />
                )}
                displayToolbar={sharedToolbar}
                preferenceActions={sharedPreferenceActions}
                beforeTable={(
                  <div style={{ marginBottom: spacing.sm }}>
                    <TableResultCount>
                      {pagination?.totalRows ?? breakdown.length}{' '}
                      {(pagination?.totalRows ?? breakdown.length) === 1 ? 'group' : 'groups'}
                      {summary ? ` · ${formatMoney(summary.netCollected.currentCents)} net collected` : ''}
                    </TableResultCount>
                  </div>
                )}
              />
            )}

            {pagination && pagination.totalRows > 0 && (
              <TablePagination
                ariaLabel="Income pagination"
                page={pagination.page}
                pageCount={pagination.totalPages}
                onPageChange={nextPage => setPage(nextPage)}
                pageSize={pageSize}
                pageSizeOptions={[...REPORT_PAGE_SIZES]}
                itemLabel={viewMode === 'transactions' ? 'payments' : 'groups'}
                onPageSizeChange={nextSize => {
                  activePrefState.updatePreferences({ ...activePrefState.preferences, pageSize: nextSize })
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
        width="min(420px, 100vw)"
        ariaLabel="Filters"
      >
        <SlidePanelHeader title="Filters" onClose={() => setFilterDrawerOpen(false)} />
        <div className={styles.drawerBody}>
          <FieldGrid columns={1}>
            <Select
              label="Comparison"
              value={draftCompare}
              onChange={event => setDraftCompare(event.target.value as ReportComparisonMode)}
            >
              {REPORT_COMPARISON_OPTIONS.map(option => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>

            {draftCompare === 'custom' && (
              <>
                <Input
                  type="date"
                  label="Compare from"
                  value={draftCompareFrom}
                  onChange={event => setDraftCompareFrom(event.target.value)}
                />
                <Input
                  type="date"
                  label="Compare to"
                  value={draftCompareTo}
                  onChange={event => setDraftCompareTo(event.target.value)}
                />
              </>
            )}

            <Select
              label="Bank deposit"
              value={draftDepositStatus}
              onChange={event => setDraftDepositStatus(event.target.value as DepositStatus | '')}
            >
              <option value="">All statuses</option>
              <option value="funded">Deposited to bank</option>
              <option value="recorded_cash">Recorded cash</option>
              <option value="recorded_check">Recorded check</option>
              <option value="unconfirmed">Deposit pending</option>
              <option value="reversed">Reversed</option>
              <option value="unmatched">Unmatched</option>
            </Select>

            <Select
              label="Category"
              value={draftCategory}
              onChange={event => setDraftCategory(event.target.value as IncomeCategory | '')}
            >
              <option value="">All categories</option>
              <option value="tuition">Tuition</option>
              <option value="booking">Studio &amp; bookings</option>
              <option value="service_order">Service orders</option>
              <option value="retail">Retail &amp; materials</option>
              <option value="unallocated">Unallocated</option>
            </Select>

            <Select
              label="Payment method"
              value={draftMethod}
              onChange={event => setDraftMethod(event.target.value)}
            >
              <option value="">All methods</option>
              {(payload?.availableMethods ?? ['Credit Card', 'Cash', 'Check']).map(method => (
                <option key={method} value={method}>{method}</option>
              ))}
            </Select>

            {(payload?.availableInstructors?.length ?? 0) > 0 && (
              <Select
                label="Instructor"
                value={draftInstructor}
                onChange={event => setDraftInstructor(event.target.value)}
              >
                <option value="">All instructors</option>
                {(payload?.availableInstructors ?? []).map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </Select>
            )}

            {(payload?.availableTags?.length ?? 0) > 0 && (
              <Select
                label="Tag"
                value={draftTag}
                onChange={event => setDraftTag(event.target.value)}
              >
                <option value="">All tags</option>
                {(payload?.availableTags ?? []).map(tag => (
                  <option key={tag} value={tag}>{tag}</option>
                ))}
              </Select>
            )}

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
              clearAllFilters()
              setFilterDrawerOpen(false)
            }}
          >
            Clear filters
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              setCompareMode(draftCompare)
              setCompareFrom(draftCompareFrom)
              setCompareTo(draftCompareTo)
              setMethodFilter(draftMethod)
              setCategoryFilter(draftCategory)
              setDepositStatusFilter(draftDepositStatus)
              setInstructorFilter(draftInstructor)
              setTagFilter(draftTag)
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

      {/* Read-only Transaction Reconciliation SlidePanel */}
      <SlidePanel
        isOpen={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        width="min(520px, 100vw)"
        ariaLabel={selectedTx ? selectedTx.holderName : 'Payment details'}
      >
        {selectedTx && (() => {
          const contactHref = selectedTx.holderPersonId
            ? `/dashboard/contacts?contact=${encodeURIComponent(selectedTx.holderPersonId)}`
            : selectedTx.accountId
              ? `/dashboard/contacts?account=${encodeURIComponent(selectedTx.accountId)}`
              : '/dashboard/contacts'
          const paymentStatusLabel = selectedTx.depositStatus === 'funded'
            ? 'Deposited to bank'
            : selectedTx.depositStatus === 'reversed'
              ? 'Reversed'
              : selectedTx.depositStatus === 'unmatched'
                ? 'Unmatched'
                : 'Paid'
          const paymentStatusTone = selectedTx.depositStatus === 'reversed'
            ? 'error' as const
            : selectedTx.depositStatus === 'unmatched'
              ? 'warning' as const
              : 'success' as const
          const otherAccountPayments = transactions.filter(
            tx => tx.accountId === selectedTx.accountId && tx.id !== selectedTx.id,
          )
          const openInvoiceModal = () => {
            const invoiceLines = selectedTx.allocations.length > 0
              ? selectedTx.allocations.map(alloc => ({
                  id: alloc.id,
                  description: alloc.offeringName,
                  subtitle: alloc.instructorName,
                  amountCents: alloc.amountCents,
                }))
              : [{
                  id: selectedTx.invoiceId || selectedTx.id,
                  description: selectedTx.invoiceDescription || selectedTx.offeringName,
                  amountCents: selectedTx.invoiceTotalCents ?? selectedTx.amountCents,
                }]
            const totalCents = selectedTx.invoiceTotalCents ?? Math.abs(selectedTx.amountCents)
            const paidCents = selectedTx.invoicePaidCents ?? Math.abs(selectedTx.amountCents)
            const remainingCents = selectedTx.invoiceRemainingCents ?? Math.max(0, totalCents - paidCents)
            setSelectedInvoice({
              reference: selectedTx.invoiceReference || selectedTx.invoiceId || 'Invoice',
              status: selectedTx.invoiceStatus || (remainingCents <= 0 ? 'Paid' : 'Open'),
              holderName: selectedTx.holderName,
              contactHref,
              studentName: selectedTx.invoiceStudentName || (selectedTx.students.length === 1 ? selectedTx.students[0].name : null),
              dueDate: selectedTx.invoiceDueDate,
              issuedDate: selectedTx.invoiceIssuedDate,
              lines: invoiceLines,
              totalCents,
              creditCents: selectedTx.invoiceCreditCents ?? 0,
              paidCents,
              remainingCents,
              payments: [{
                id: selectedTx.id,
                date: selectedTx.postedDate,
                method: selectedTx.method,
                status: paymentStatusLabel,
                payer: selectedTx.payer && selectedTx.payer !== selectedTx.holderName ? selectedTx.payer : null,
                amountCents: selectedTx.amountCents,
              }],
            })
          }

          return (
            <>
              <SlidePanelHeader
                title={selectedTx.holderName}
                onClose={() => setSelectedTx(null)}
                actions={(
                  <ContactProfileLink
                    name="Contacts"
                    href={contactHref}
                    style={{ fontSize: typography.sizeBase, color: colors.link, fontWeight: typography.weightMedium }}
                  />
                )}
              />
              <div className={styles.drawerBody}>
                <DenseSectionPanel title="Payment" headingLevel="h3">
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.lg }}>
                    <div>
                      <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Amount</div>
                      <div className={styles.kpiValue}>{formatMoney(selectedTx.amountCents)}</div>
                    </div>
                    <div>
                      <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Status</div>
                      <div style={{ marginTop: spacing.xs }}>
                        <Badge size="sm" variant={paymentStatusTone}>{paymentStatusLabel}</Badge>
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.md, marginTop: spacing.lg, paddingTop: spacing.md, borderTop: `1px solid ${colors.borderLight}` }}>
                    <div>
                      <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Date</div>
                      <div className={styles.tabular}>{formatDateOnly(selectedTx.postedDate)}</div>
                    </div>
                    <div>
                      <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Method</div>
                      <div>{selectedTx.method}</div>
                    </div>
                    {selectedTx.payer && selectedTx.payer !== selectedTx.holderName && (
                      <div>
                        <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Payer</div>
                        <div>{selectedTx.payer}</div>
                      </div>
                    )}
                    {selectedTx.fundedDate && (
                      <div>
                        <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Deposited to bank</div>
                        <div className={styles.tabular}>{formatDateOnly(selectedTx.fundedDate)}</div>
                      </div>
                    )}
                    {selectedTx.fundedAmountCents !== null && selectedTx.fundedAmountCents !== selectedTx.amountCents && (
                      <div>
                        <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Bank deposit amount</div>
                        <div className={styles.tabular}>{formatMoney(selectedTx.fundedAmountCents)}</div>
                      </div>
                    )}
                  </div>
                </DenseSectionPanel>

                <DenseSectionPanel
                  title="Invoice"
                  headingLevel="h3"
                  actions={(selectedTx.invoiceId || selectedTx.invoiceReference) ? (
                    <Button variant="secondary" size="sm" onClick={openInvoiceModal}>
                      View invoice
                    </Button>
                  ) : undefined}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.md, marginBottom: spacing.md }}>
                    <div>
                      <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Invoice</div>
                      {(selectedTx.invoiceId || selectedTx.invoiceReference) ? (
                        <ButtonBase
                          type="button"
                          onClick={openInvoiceModal}
                          style={{ color: colors.link, fontWeight: typography.weightMedium, textAlign: 'left', cursor: 'pointer' }}
                        >
                          {selectedTx.invoiceReference || selectedTx.invoiceId}
                        </ButtonBase>
                      ) : (
                        <div>Unmatched payment</div>
                      )}
                    </div>
                    {selectedTx.invoiceDueDate && (
                      <div>
                        <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Due date</div>
                        <div className={styles.tabular}>{formatDateOnly(selectedTx.invoiceDueDate)}</div>
                      </div>
                    )}
                  </div>
                  <div style={{ borderTop: `1px solid ${colors.borderLight}`, paddingTop: spacing.sm }}>
                    {selectedTx.allocations.map(alloc => (
                      <div key={alloc.id} className={styles.listRow}>
                        <div>
                          <div style={{ fontWeight: typography.weightMedium }}>{alloc.offeringName}</div>
                          {alloc.instructorName && (
                            <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                              {alloc.instructorName}
                            </div>
                          )}
                        </div>
                        <div className={styles.tabular} style={{ fontWeight: typography.weightSemibold }}>
                          {formatMoney(alloc.amountCents)}
                        </div>
                      </div>
                    ))}
                  </div>
                </DenseSectionPanel>

                {otherAccountPayments.length > 0 && (
                  <DenseSectionPanel title="Other payments from this account" headingLevel="h3">
                    <div>
                      {otherAccountPayments.map(other => (
                        <ButtonBase
                          key={other.id}
                          type="button"
                          className={styles.listRow}
                          style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                          onClick={() => setSelectedTx(other)}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: typography.weightMedium, color: colors.text }}>{other.offeringName}</div>
                            <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                              {formatDateOnly(other.postedDate)} · {other.method}
                            </div>
                          </div>
                          <div className={styles.tabular} style={{ fontWeight: typography.weightSemibold, color: colors.text, flexShrink: 0 }}>
                            {formatMoney(other.amountCents)}
                          </div>
                        </ButtonBase>
                      ))}
                    </div>
                  </DenseSectionPanel>
                )}
              </div>
            </>
          )
        })()}
      </SlidePanel>

      <ReportingInvoiceModal
        invoice={selectedInvoice}
        onClose={() => setSelectedInvoice(null)}
      />

      {/* Read-only Grouped Breakdown Trace SlidePanel */}
      <SlidePanel
        isOpen={Boolean(selectedGroup)}
        onClose={() => setSelectedGroup(null)}
        width="min(520px, 100vw)"
        ariaLabel={selectedGroup ? selectedGroup.label : 'Collection breakdown'}
      >
        {selectedGroup && (
          <>
            <SlidePanelHeader title={selectedGroup.label} onClose={() => setSelectedGroup(null)} />
            <div className={styles.drawerBody}>
              <DenseSectionPanel title="Summary" headingLevel="h3">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.lg }}>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Net collected</div>
                    <div className={styles.kpiValue}>{formatMoney(selectedGroup.netCollectedCents)}</div>
                  </div>
                  <div>
                    <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Receipts</div>
                    <div className={styles.kpiValue}>{formatMoney(selectedGroup.grossReceiptsCents)}</div>
                  </div>
                </div>
              </DenseSectionPanel>

              <DenseSectionPanel title="Matching payments" headingLevel="h3">
                {selectedGroup.transactions.length === 0 ? (
                  <div style={{ color: colors.textSecondary }}>No payments in this period</div>
                ) : (
                  <div>
                    {selectedGroup.transactions.map(tx => (
                      <div key={tx.id} className={styles.listRow}>
                        <div style={{ minWidth: 0 }}>
                          <ButtonBase
                            type="button"
                            style={{ fontWeight: typography.weightSemibold, color: colors.text, textAlign: 'left' }}
                            onClick={() => {
                              setSelectedGroup(null)
                              setSelectedTx(tx)
                            }}
                          >
                            {tx.holderName}
                          </ButtonBase>
                          <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                            {formatDateOnly(tx.postedDate)} · {tx.method} · {tx.depositStatusLabel}
                          </div>
                        </div>
                        <div className={styles.tabular} style={{ fontWeight: typography.weightSemibold, flexShrink: 0 }}>
                          {formatMoney(tx.amountCents)}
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

      {/* Save View Modal */}
      <Modal isOpen={saveModalOpen} onClose={() => setSaveModalOpen(false)} size="sm">
        <ModalHeader title="Save view" onClose={() => setSaveModalOpen(false)} />
        <ModalBody>
          <Input
            label="View name"
            placeholder="Monthly deposits"
            value={saveViewName}
            maxLength={80}
            onChange={event => setSaveViewName(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') handleSaveView()
            }}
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

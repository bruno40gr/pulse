export const MAX_REPORT_KPI_CARDS = 3
export const MAX_REPORT_KPI_PRESETS = 6

export type KpiValueFormat = 'currency' | 'signed-currency' | 'count' | 'percent'

export type KpiFilterFieldOption = {
  key: string
  label: string
  values: { value: string; label: string }[]
}

export type ReportKpiMetricDefinition = {
  id: string
  defaultLabel: string
  format: KpiValueFormat
  /** Optional tone hint for emphasis (e.g. overdue balances). */
  emphasis?: 'default' | 'error' | 'success'
  /** Filter dimensions allowed when manufacturing a custom filtered KPI card. */
  allowedFilterKeys?: string[]
}

export type CustomKpiCardConfig = {
  id: string
  metricId: string
  label: string
  filterKey?: string
  filterValue?: string
}

export type ReportKpiPreset = CustomKpiCardConfig & {
  description: string
}

export type ResolvedKpiCard = {
  id: string
  metricId: string
  label: string
  displayValue: string
  subtext?: string | null
  emphasis?: 'default' | 'error' | 'success'
  active?: boolean
  onClick?: () => void
  filterKey?: string
  filterValue?: string
}

export function reportKpiStorageKey(tenantId: string, membershipId: string, reportId: string): string {
  return `odeon:reporting-kpis:v1:${encodeURIComponent(tenantId)}:${encodeURIComponent(membershipId)}:${encodeURIComponent(reportId)}`
}

export function normalizeCustomKpiCards(
  raw: unknown,
  catalog: readonly ReportKpiMetricDefinition[],
  defaults: readonly CustomKpiCardConfig[],
): CustomKpiCardConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) return defaults.slice(0, MAX_REPORT_KPI_CARDS).map(c => ({ ...c }))
  const byMetric = new Map(catalog.map(m => [m.id, m]))
  const result: CustomKpiCardConfig[] = []
  const seenIds = new Set<string>()

  for (let idx = 0; idx < raw.length && result.length < MAX_REPORT_KPI_CARDS; idx++) {
    const item = raw[idx]
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const metricId = typeof rec.metricId === 'string' ? rec.metricId.trim() : ''
    const def = byMetric.get(metricId)
    if (!def) continue

    const rawId = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `slot-${idx + 1}`
    const id = seenIds.has(rawId) ? `slot-${result.length + 1}-${metricId}` : rawId
    seenIds.add(id)

    const rawLabel = typeof rec.label === 'string' ? rec.label.trim().slice(0, 48) : ''
    const label = rawLabel || def.defaultLabel

    const rawFilterKey = typeof rec.filterKey === 'string' ? rec.filterKey.trim() : ''
    const rawFilterValue = typeof rec.filterValue === 'string' ? rec.filterValue.trim().slice(0, 80) : ''
    const filterAllowed = rawFilterKey && rawFilterValue && (def.allowedFilterKeys?.includes(rawFilterKey) ?? false)

    result.push({
      id,
      metricId,
      label,
      ...(filterAllowed ? { filterKey: rawFilterKey, filterValue: rawFilterValue } : {}),
    })
  }

  return result.length > 0 ? result : defaults.slice(0, MAX_REPORT_KPI_CARDS).map(c => ({ ...c }))
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export function formatKpiValue(value: number | null, format: KpiValueFormat): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable'
  switch (format) {
    case 'currency':
      return usd.format(value / 100)
    case 'signed-currency': {
      const sign = value > 0 ? '+' : ''
      return `${sign}${usd.format(value / 100)}`
    }
    case 'percent':
      return `${value}%`
    case 'count':
      return String(Math.round(value))
  }
}

import type { ReportingAskTarget } from './reporting-ask'

const fields: Record<ReportingAskTarget, string[]> = {
  income: ['compare', 'compareFrom', 'compareTo', 'view', 'category', 'depositStatus', 'method', 'instructor', 'tag'],
  payments: ['show', 'bucket', 'method', 'payer', 'outcome'],
  tuition: ['movement', 'instrument', 'program', 'instructor'],
  makeups: ['attendance', 'makeupStatus', 'instrument', 'instructor'],
  payroll: ['teacher', 'onlyExceptions', 'onlyCovers'],
}

export function reportTarget(value: string | null): ReportingAskTarget | undefined {
  return value && Object.hasOwn(fields, value) ? value as ReportingAskTarget : undefined
}

// Exclude pagination, export settings, tenant and calculated KPI values on both sides.
export function reportContext(id: ReportingAskTarget, params: URLSearchParams) {
  const context = new URLSearchParams({ report: id })
  for (const key of ['period', 'from', 'to', 'search', ...fields[id]]) {
    const value = params.get(key)?.trim()
    if (value) context.set(key, value)
  }
  return context
}

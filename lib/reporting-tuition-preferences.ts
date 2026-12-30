import type { TablePreferenceSchema } from './table-preferences'

export const REPORTING_TUITION_TABLE_SCHEMA: TablePreferenceSchema = {
  storagePrefix: 'odeon:reporting-tuition-table:v1',
  columnIds: [
    'account',
    'program',
    'instructor',
    'movement',
    'monthlyTuition',
    'effectiveDate',
    'status',
    'cadence',
  ],
  defaultColumns: [
    'account',
    'program',
    'movement',
    'monthlyTuition',
    'effectiveDate',
    'status',
  ],
  requiredColumns: ['account'],
  sortKeys: ['effectiveDate', 'monthlyTuition', 'holderName', 'program'],
  defaultSort: { key: 'effectiveDate', direction: 'desc' },
  pageSizes: [25, 50, 100, 250],
  defaultPageSize: 50,
}

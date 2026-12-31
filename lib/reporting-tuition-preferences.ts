import type { TablePreferenceSchema } from './table-preferences'

export const REPORTING_TUITION_TABLE_SCHEMA: TablePreferenceSchema = {
  storagePrefix: 'odeon:reporting-tuition-table:v2',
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
    'instructor',
    'movement',
    'monthlyTuition',
  ],
  requiredColumns: ['account'],
  sortKeys: ['effectiveDate', 'monthlyTuition', 'holderName', 'program'],
  defaultSort: { key: 'monthlyTuition', direction: 'desc' },
  pageSizes: [25, 50, 100, 250],
  defaultPageSize: 50,
}

import type { TablePreferenceSchema } from './table-preferences'

export const REPORTING_MAKEUPS_TABLE_SCHEMA: TablePreferenceSchema = {
  storagePrefix: 'odeon:reporting-makeups-table:v2',
  columnIds: [
    'account',
    'instructor',
    'attendance',
    'bookedOrExpiry',
    'instrument',
    'lessonDate',
    'policyNote',
  ],
  defaultColumns: [
    'account',
    'instructor',
    'attendance',
    'bookedOrExpiry',
  ],
  requiredColumns: ['account'],
  sortKeys: ['lessonDate', 'holderName', 'instructor', 'expiresAt'],
  defaultSort: { key: 'lessonDate', direction: 'desc' },
  pageSizes: [25, 50, 100, 250],
  defaultPageSize: 50,
}

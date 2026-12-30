import type { TablePreferenceSchema } from './table-preferences'

export const REPORTING_MAKEUPS_TABLE_SCHEMA: TablePreferenceSchema = {
  storagePrefix: 'odeon:reporting-makeups-table:v1',
  columnIds: [
    'account',
    'lessonDate',
    'instructor',
    'attendance',
    'makeupStatus',
    'bookedOrExpiry',
    'instrument',
    'policyNote',
  ],
  defaultColumns: [
    'account',
    'lessonDate',
    'instructor',
    'attendance',
    'makeupStatus',
    'bookedOrExpiry',
  ],
  requiredColumns: ['account'],
  sortKeys: ['lessonDate', 'holderName', 'instructor', 'expiresAt'],
  defaultSort: { key: 'lessonDate', direction: 'desc' },
  pageSizes: [25, 50, 100, 250],
  defaultPageSize: 50,
}

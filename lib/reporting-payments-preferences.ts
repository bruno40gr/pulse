import type { TablePreferenceSchema } from './table-preferences'

export const REPORTING_PAYMENTS_TABLE_SCHEMA: TablePreferenceSchema = {
  storagePrefix: 'odeon:reporting-payments-table:v1',
  columnIds: [
    'account',
    'outstanding',
    'overdue',
    'oldestDue',
    'lastPayment',
    'status',
    'failureReason',
    'cardOnFile',
  ],
  defaultColumns: [
    'account',
    'overdue',
    'oldestDue',
    'lastPayment',
    'status',
    'failureReason',
  ],
  requiredColumns: ['account'],
  sortKeys: ['oldestDue', 'overdue', 'outstanding', 'holderName'],
  defaultSort: { key: 'oldestDue', direction: 'asc' },
  pageSizes: [25, 50, 100, 250],
  defaultPageSize: 50,
}

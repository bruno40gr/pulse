import type { TablePreferenceSchema } from './table-preferences'

export const REPORTING_PAYROLL_TABLE_SCHEMA: TablePreferenceSchema = {
  storagePrefix: 'odeon:reporting-payroll-table:v1',
  columnIds: [
    'teacher',
    'confirmedHours',
    'confirmedLessons',
    'confirmedPay',
    'exceptions',
    'coveredLessons',
  ],
  defaultColumns: [
    'teacher',
    'confirmedHours',
    'confirmedLessons',
    'confirmedPay',
    'exceptions',
  ],
  requiredColumns: ['teacher'],
  sortKeys: ['teacherName', 'confirmedMinutes', 'confirmedPay', 'exceptions'],
  defaultSort: { key: 'confirmedMinutes', direction: 'desc' },
  pageSizes: [25, 50, 100, 250],
  defaultPageSize: 50,
}

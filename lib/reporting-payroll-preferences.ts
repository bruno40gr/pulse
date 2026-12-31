import type { TablePreferenceSchema } from './table-preferences'

export const REPORTING_PAYROLL_TABLE_SCHEMA: TablePreferenceSchema = {
  storagePrefix: 'odeon:reporting-payroll-table:v2',
  columnIds: [
    'teacher',
    'confirmedHours',
    'adminHours',
    'totalHours',
    'confirmedLessons',
    'adminShifts',
    'coveredLessons',
  ],
  defaultColumns: [
    'teacher',
    'confirmedHours',
    'adminHours',
    'totalHours',
    'confirmedLessons',
  ],
  requiredColumns: ['teacher'],
  sortKeys: ['teacherName', 'totalMinutes', 'confirmedMinutes', 'adminMinutes'],
  defaultSort: { key: 'totalMinutes', direction: 'desc' },
  pageSizes: [25, 50, 100, 250],
  defaultPageSize: 50,
}

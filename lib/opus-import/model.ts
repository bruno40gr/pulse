export type ImportReportType = 'attendance' | 'subscriptions'

export type ImportAction =
  | 'no_change'
  | 'update_attendance'
  | 'update_subscription'
  | 'create_subscription'
  | 'review'

export type ImportRowState = 'pending' | 'review' | 'applied' | 'skipped' | 'failed'

export type ImportBatchState =
  | 'staging'
  | 'awaiting_review'
  | 'committing'
  | 'committed'
  | 'committed_with_errors'
  | 'failed'
  | 'superseded'

export type ImportIssue = {
  code: string
  message: string
  field?: string
}

export type ImportSourceValues = Record<string, string>

export type AttendanceEntry = {
  session_date: string
  status: string
  source_key?: string
  source_id?: string
  source_client_id?: string
}

export type DirectoryEnrollment = {
  id: string
  status: string | null
  instrument: string | null
  service_type: string | null
  plan_name: string | null
  session_name: string | null
  instructor_person_id: string | null
  custom_fields: Record<string, unknown> | null
}

export type DirectoryStudent = {
  id: string
  client_status: string | null
  last_attended: string | null
  enrollments: DirectoryEnrollment[]
}

export type DirectoryPerson = {
  id: string
  first_name: string | null
  last_name: string | null
  external_id: string | null
  students: DirectoryStudent[]
}

export type ImportDirectory = {
  peopleByExternalId: Map<string, DirectoryPerson[]>
  enrollmentBySubscriptionId: Map<string, { person: DirectoryPerson; student: DirectoryStudent; enrollment: DirectoryEnrollment }[]>
  calendarEnrollmentIds?: Set<string>
  calendarEnrollmentSlots?: Map<string, { date: string; wallStart: string }[]>
}

export type PlannedRow = {
  rowNumber: number
  sourceKey: string
  sourceClientId: string
  sourceSubscriptionId: string | null
  action: ImportAction
  issues: ImportIssue[]
  targetPersonId: string | null
  targetStudentId: string | null
  targetEnrollmentId: string | null
  currentValue: Record<string, unknown> | null
  proposedValue: Record<string, unknown> | null
  sourceValues: ImportSourceValues
}

export type ImportSummary = {
  total: number
  no_change: number
  update_attendance: number
  update_subscription: number
  create_subscription: number
  review: number
}

export function summarize(rows: Pick<PlannedRow, 'action'>[]): ImportSummary {
  const summary: ImportSummary = {
    total: rows.length,
    no_change: 0,
    update_attendance: 0,
    update_subscription: 0,
    create_subscription: 0,
    review: 0,
  }
  for (const row of rows) summary[row.action] += 1
  return summary
}

export function personName(person: DirectoryPerson): string {
  return `${person.first_name || ''} ${person.last_name || ''}`.trim()
}

import Papa from 'papaparse'
import { parseSessionDate } from '@/lib/csv-parser'
import { ImportValidationError } from './errors'
import type {
  DirectoryEnrollment,
  ImportDirectory,
  ImportIssue,
  ImportSourceValues,
  PlannedRow,
} from './model'

export const SUBSCRIPTION_REQUIRED_HEADERS = [
  'Id',
  'Client Id',
  'Primary Staff Id',
  'Service Name',
  'Plan Name',
  'Status',
  'Start Date',
  'End Date',
] as const

export type SubscriptionStatus = 'active' | 'ended' | 'pending' | 'on_hold' | 'unknown'

export type SubscriptionSourceRow = {
  rowNumber: number
  subscriptionId: string
  clientId: string
  staffId: string
  staffName: string
  serviceName: string
  planName: string
  status: SubscriptionStatus
  rawStatus: string
  startDate: string | null
  endDate: string | null
  endedReason: string
  values: ImportSourceValues
}

function text(value: unknown): string {
  return value == null ? '' : String(value).trim()
}

export function parseSubscriptionStatus(value: string): SubscriptionStatus {
  const status = value.trim().toLowerCase()
  if (status === 'active') return 'active'
  if (status === 'ended') return 'ended'
  if (status === 'pending') return 'pending'
  if (status === 'on hold' || status === 'on_hold' || status === 'hold') return 'on_hold'
  return 'unknown'
}

export function parseSubscriptionCsv(csv: string): SubscriptionSourceRow[] {
  const parsed = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: header => header.replace(/^\uFEFF/, '').trim(),
  })
  const headers = parsed.meta.fields || []
  const missing = SUBSCRIPTION_REQUIRED_HEADERS.filter(header => !headers.includes(header))
  if (missing.length) throw new ImportValidationError(`Subscription export is missing: ${missing.join(', ')}.`)
  if (parsed.errors.length) throw new ImportValidationError('Subscription export could not be parsed as CSV.')
  if (!parsed.data.length) throw new ImportValidationError('Subscription export has no data rows.')

  const seen = new Set<string>()
  return parsed.data.map((row, index) => {
    const rowNumber = index + 2
    const subscriptionId = text(row.Id).toLowerCase()
    const clientId = text(row['Client Id']).toLowerCase()
    if (!subscriptionId || !clientId) throw new ImportValidationError(`Subscription row ${rowNumber} is missing Id or Client Id.`)
    if (seen.has(subscriptionId)) throw new ImportValidationError(`Subscription row ${rowNumber} repeats Id.`)
    seen.add(subscriptionId)
    const rawStatus = text(row.Status)
    return {
      rowNumber,
      subscriptionId,
      clientId,
      staffId: text(row['Primary Staff Id']),
      staffName: text(row['Primary Staff Name']),
      serviceName: text(row['Service Name']),
      planName: text(row['Plan Name']),
      status: parseSubscriptionStatus(rawStatus),
      rawStatus,
      startDate: parseSessionDate(text(row['Start Date'])),
      endDate: parseSessionDate(text(row['End Date'])),
      endedReason: text(row['Ended Reason']),
      values: Object.fromEntries(Object.entries(row).map(([key, value]) => [key, text(value)])),
    }
  })
}

export function deriveSubscriptionInstrument(serviceName: string): string {
  return serviceName.replace(/\s*-\s*Level\s+\d+.*$/i, '').replace(/\s*\(.*$/, '').trim()
}

export function deriveSubscriptionServiceType(serviceName: string, planName: string): string {
  const value = `${serviceName} ${planName}`
  if (/semi[ -]?private/i.test(value)) return 'semi-private'
  if (/group|band|little rockers/i.test(value)) return 'group'
  if (/private/i.test(planName)) return 'private'
  return ''
}

export function subscriptionSourceFields(row: SubscriptionSourceRow): Record<string, string> {
  return {
    subscription_id: row.subscriptionId,
    source_status: row.status,
    source_client_id: row.clientId,
    source_staff_id: row.staffId,
    source_staff_name: row.staffName,
    source_service_name: row.serviceName,
    source_plan_name: row.planName,
    source_start_date: row.startDate || '',
    source_end_date: row.endDate || '',
    source_ended_reason: row.endedReason,
    imported_from: 'opus1',
  }
}

export function subscriptionState(enrollment: DirectoryEnrollment) {
  const fields = enrollment.custom_fields || {}
  return {
    status: enrollment.status || null,
    subscription_id: typeof fields.subscription_id === 'string' ? fields.subscription_id : null,
    source_status: typeof fields.source_status === 'string' ? fields.source_status : null,
    source_client_id: typeof fields.source_client_id === 'string' ? fields.source_client_id : null,
    ended_at: typeof fields.ended_at === 'string' ? fields.ended_at : null,
    ended_reason: typeof fields.ended_reason === 'string' ? fields.ended_reason : null,
  }
}

function reviewRow(row: SubscriptionSourceRow, issue: ImportIssue): PlannedRow {
  return {
    rowNumber: row.rowNumber,
    sourceKey: row.subscriptionId,
    sourceClientId: row.clientId,
    sourceSubscriptionId: row.subscriptionId,
    action: 'review',
    issues: [issue],
    targetPersonId: null,
    targetStudentId: null,
    targetEnrollmentId: null,
    currentValue: null,
    proposedValue: null,
    sourceValues: row.values,
  }
}

export function planSubscriptionRow(row: SubscriptionSourceRow, directory: ImportDirectory): PlannedRow {
  const rawEndDate = text(row.values['End Date'])
  const noEnd = !rawEndDate || /^no end$/i.test(rawEndDate)
  const invalidEndDate = Boolean(rawEndDate) && !noEnd && !row.endDate
  if (!row.startDate || invalidEndDate || (row.status === 'ended' && !row.endDate)) {
    return reviewRow(row, { code: 'invalid_subscription_date', message: 'Start Date or End Date is not a valid date.' })
  }
  if (row.status === 'pending' || row.status === 'on_hold' || row.status === 'unknown') {
    return reviewRow(row, {
      code: row.status === 'unknown' ? 'unknown_subscription_status' : 'status_requires_policy',
      message: row.status === 'unknown'
        ? `Subscription status “${row.rawStatus}” is not recognised.`
        : `Subscription status “${row.rawStatus}” is review-only until its Odeon mapping is agreed.`,
    })
  }

  const people = directory.peopleByExternalId.get(row.clientId) || []
  if (people.length === 0) return reviewRow(row, { code: 'client_not_found', message: 'No Odeon student has this Client Id.' })
  if (people.length > 1) return reviewRow(row, { code: 'client_ambiguous', message: 'More than one Odeon person has this Client Id.' })
  const person = people[0]
  if (person.students.length !== 1) return reviewRow(row, { code: 'student_ambiguous', message: 'This person does not have exactly one student record.' })
  const student = person.students[0]

  const existing = directory.enrollmentBySubscriptionId.get(row.subscriptionId) || []
  if (existing.length > 1) return reviewRow(row, { code: 'subscription_ambiguous', message: 'More than one enrollment carries this subscription Id.' })
  if (existing.length === 1) {
    const target = existing[0]
    if (target.person.id !== person.id || target.student.id !== student.id) {
      return reviewRow(row, { code: 'subscription_owned_by_other_student', message: 'This subscription is recorded under another student.' })
    }
    const desiredStatus = row.status === 'ended' ? 'ended' : 'active'
    const patch = subscriptionSourceFields(row)
    const desiredEndedAt = row.status === 'ended' ? row.endDate : null
    const desiredEndedReason = row.status === 'ended' ? row.endedReason : null
    const currentFields = target.enrollment.custom_fields || {}
    const current = subscriptionState(target.enrollment)
    const changed = target.enrollment.status !== desiredStatus
      || Object.entries(patch).some(([key, value]) => currentFields[key] !== value)
      || (typeof currentFields.ended_at === 'string' ? currentFields.ended_at : null) !== desiredEndedAt
      || (typeof currentFields.ended_reason === 'string' ? currentFields.ended_reason : null) !== desiredEndedReason
    return {
      rowNumber: row.rowNumber,
      sourceKey: row.subscriptionId,
      sourceClientId: row.clientId,
      sourceSubscriptionId: row.subscriptionId,
      action: changed ? 'update_subscription' : 'no_change',
      issues: [],
      targetPersonId: person.id,
      targetStudentId: student.id,
      targetEnrollmentId: target.enrollment.id,
      currentValue: current,
      proposedValue: changed ? { status: desiredStatus, custom_fields_patch: patch, ended_at: desiredEndedAt, ended_reason: desiredEndedReason } : null,
      sourceValues: row.values,
    }
  }

  if (row.status === 'ended') return reviewRow(row, { code: 'ended_subscription_not_in_odeon', message: 'This ended subscription has no Odeon enrollment; decide whether to create historical enrollment.' })
  return {
    rowNumber: row.rowNumber,
    sourceKey: row.subscriptionId,
    sourceClientId: row.clientId,
    sourceSubscriptionId: row.subscriptionId,
    action: 'create_subscription',
    issues: [],
    targetPersonId: person.id,
    targetStudentId: student.id,
    targetEnrollmentId: null,
    currentValue: null,
    proposedValue: {
      status: 'active',
      instrument: deriveSubscriptionInstrument(row.serviceName),
      service_type: deriveSubscriptionServiceType(row.serviceName, row.planName),
      plan_name: row.planName,
      session_name: row.serviceName,
      custom_fields: subscriptionSourceFields(row),
    },
    sourceValues: row.values,
  }
}

export function planSubscriptions(rows: SubscriptionSourceRow[], directory: ImportDirectory): PlannedRow[] {
  return rows.map(row => planSubscriptionRow(row, directory))
}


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

function nameParts(value: string): { first_name: string; last_name: string } {
  const parts = value.trim().split(/\s+/).filter(Boolean)
  return { first_name: parts[0] || '', last_name: parts.slice(1).join(' ') }
}

function familyProposal(row: SubscriptionSourceRow) {
  const student = nameParts(text(row.values['Client Name']))
  const payer = nameParts(text(row.values['Payer Name']))
  const payerEmail = text(row.values['Payer Email'])
  return {
    account: { name: text(row.values['Payer Name']) || text(row.values['Client Name']), email: payerEmail },
    holder: { ...(payer.first_name ? payer : student), email: payerEmail },
    student: {
      ...student,
      email: text(row.values['Client Email']).replace(/^-$/, ''),
      external_id: row.clientId,
      client_status: text(row.values['Client Status']).toLowerCase() || 'member',
    },
  }
}

function desiredStatus(row: SubscriptionSourceRow): 'active' | 'pending' | 'ended' {
  return row.status === 'ended' ? 'ended' : row.status === 'pending' ? 'pending' : 'active'
}

function subscriptionPlan(row: SubscriptionSourceRow, family?: ReturnType<typeof familyProposal>): Record<string, unknown> {
  return {
    status: desiredStatus(row),
    instrument: deriveSubscriptionInstrument(row.serviceName),
    service_type: deriveSubscriptionServiceType(row.serviceName, row.planName),
    plan_name: row.planName,
    session_name: row.serviceName,
    custom_fields: subscriptionSourceFields(row),
    ...(family ? { family } : {}),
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

function replacementKey(row: SubscriptionSourceRow): string {
  return `${row.clientId}|${deriveSubscriptionInstrument(row.serviceName).trim().toLowerCase()}`
}

function supersededRow(row: SubscriptionSourceRow, replacement: SubscriptionSourceRow): PlannedRow {
  return {
    rowNumber: row.rowNumber,
    sourceKey: row.subscriptionId,
    sourceClientId: row.clientId,
    sourceSubscriptionId: row.subscriptionId,
    action: 'no_change',
    issues: [{
      code: 'superseded_by_active_subscription',
      message: `Superseded by ${replacement.status} subscription ${replacement.subscriptionId}.`,
    }],
    targetPersonId: null,
    targetStudentId: null,
    targetEnrollmentId: null,
    currentValue: null,
    proposedValue: null,
    sourceValues: row.values,
  }
}

function supersededSubscriptionIds(student: { enrollments: DirectoryEnrollment[] }): Set<string> {
  const ids = new Set<string>()
  for (const enrollment of student.enrollments) {
    const value = enrollment.custom_fields?.superseded_subscription_ids
    if (!Array.isArray(value)) continue
    for (const id of value) if (typeof id === 'string' && id) ids.add(id.toLowerCase())
  }
  return ids
}

export function planSubscriptionRow(row: SubscriptionSourceRow, directory: ImportDirectory): PlannedRow {
  const rawEndDate = text(row.values['End Date'])
  const noEnd = !rawEndDate || /^no end$/i.test(rawEndDate)
  const invalidEndDate = Boolean(rawEndDate) && !noEnd && !row.endDate
  if (!row.startDate || invalidEndDate || (row.status === 'ended' && !row.endDate)) {
    return reviewRow(row, { code: 'invalid_subscription_date', message: 'Start Date or End Date is not a valid date.' })
  }
  if (row.status === 'on_hold' || row.status === 'unknown') {
    return reviewRow(row, {
      code: row.status === 'unknown' ? 'unknown_subscription_status' : 'status_requires_policy',
      message: row.status === 'unknown'
        ? `Subscription status “${row.rawStatus}” is not recognised.`
        : `Subscription status “${row.rawStatus}” is review-only until its Odeon mapping is agreed.`,
    })
  }

  const people = directory.peopleByExternalId.get(row.clientId) || []
  if (people.length > 1) return reviewRow(row, { code: 'client_ambiguous', message: 'More than one Odeon person has this Client Id.' })

  if (people.length === 0) {
    if (row.status === 'ended') return reviewRow(row, { code: 'ended_subscription_not_in_odeon', message: 'This ended subscription has no Odeon enrollment; decide whether to create historical enrollment.' })
    const family = familyProposal(row)
    if (!family.holder.first_name || !family.student.first_name || !family.holder.email) {
      return reviewRow(row, { code: 'account_holder_email_required', message: 'A new student needs a payer name and email to create the family account.' })
    }
    return {
      rowNumber: row.rowNumber,
      sourceKey: row.subscriptionId,
      sourceClientId: row.clientId,
      sourceSubscriptionId: row.subscriptionId,
      action: 'create_subscription',
      issues: [],
      targetPersonId: null,
      targetStudentId: null,
      targetEnrollmentId: null,
      currentValue: null,
      proposedValue: subscriptionPlan(row, family),
      sourceValues: row.values,
    }
  }

  const person = people[0]
  if (person.students.length !== 1) return reviewRow(row, { code: 'student_ambiguous', message: 'This person does not have exactly one student record.' })
  const student = person.students[0]
  const superseded = supersededSubscriptionIds(student)
  if (superseded.has(row.subscriptionId)) {
    return {
      rowNumber: row.rowNumber,
      sourceKey: row.subscriptionId,
      sourceClientId: row.clientId,
      sourceSubscriptionId: row.subscriptionId,
      action: 'no_change',
      issues: [{ code: 'retired_subscription', message: 'This subscription was merged into the current enrollment.' }],
      targetPersonId: person.id,
      targetStudentId: student.id,
      targetEnrollmentId: null,
      currentValue: null,
      proposedValue: null,
      sourceValues: row.values,
    }
  }

  const existing = directory.enrollmentBySubscriptionId.get(row.subscriptionId) || []
  if (existing.length > 1) return reviewRow(row, { code: 'subscription_ambiguous', message: 'More than one enrollment carries this subscription Id.' })
  if (existing.length === 0 && row.status === 'active' && row.staffId) {
    const instrument = deriveSubscriptionInstrument(row.serviceName).trim().toLowerCase()
    const sameService = student.enrollments.filter(enrollment =>
      enrollment.status === 'active'
      && String(enrollment.instrument || '').trim().toLowerCase() === instrument
      && enrollment.instructor_person_id === row.staffId)
    if (sameService.length > 1) return reviewRow(row, { code: 'active_service_ambiguous', message: 'More than one active enrollment matches this service and teacher.' })
    if (sameService.length === 1) {
      const target = sameService[0]
      const current = subscriptionState(target)
      const prior = [...(Array.isArray(target.custom_fields?.superseded_subscription_ids) ? target.custom_fields.superseded_subscription_ids : [])]
      if (current.subscription_id && current.subscription_id !== row.subscriptionId) prior.push(current.subscription_id)
      return {
        rowNumber: row.rowNumber,
        sourceKey: row.subscriptionId,
        sourceClientId: row.clientId,
        sourceSubscriptionId: row.subscriptionId,
        action: 'update_subscription',
        issues: [],
        targetPersonId: person.id,
        targetStudentId: student.id,
        targetEnrollmentId: target.id,
        currentValue: current,
        proposedValue: {
          status: 'active',
          custom_fields_patch: {
            ...subscriptionSourceFields(row),
            ...(prior.length ? { superseded_subscription_ids: [...new Set(prior)] } : {}),
          },
          ended_at: null,
          ended_reason: null,
        },
        sourceValues: row.values,
      }
    }
  }

  if (existing.length === 1) {
    const target = existing[0]
    if (target.person.id !== person.id || target.student.id !== student.id) {
      return reviewRow(row, { code: 'subscription_owned_by_other_student', message: 'This subscription is recorded under another student.' })
    }
    const nextStatus = desiredStatus(row)
    const patch = subscriptionSourceFields(row)
    const desiredEndedAt = row.status === 'ended' ? row.endDate : null
    const desiredEndedReason = row.status === 'ended' ? row.endedReason : null
    const currentFields = target.enrollment.custom_fields || {}
    const current = subscriptionState(target.enrollment)
    const changed = target.enrollment.status !== nextStatus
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
      proposedValue: changed ? { status: nextStatus, custom_fields_patch: patch, ended_at: desiredEndedAt, ended_reason: desiredEndedReason } : null,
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
    proposedValue: subscriptionPlan(row),
    sourceValues: row.values,
  }
}

export function planSubscriptions(rows: SubscriptionSourceRow[], directory: ImportDirectory): PlannedRow[] {
  const activeByKey = new Map<string, SubscriptionSourceRow[]>()
  for (const row of rows) {
    if (row.status !== 'active' && row.status !== 'pending') continue
    const key = replacementKey(row)
    activeByKey.set(key, [...(activeByKey.get(key) || []), row])
  }
  return rows.map(row => {
    if (row.status === 'ended' && row.startDate) {
      const replacement = (activeByKey.get(replacementKey(row)) || []).find(candidate =>
        candidate.subscriptionId !== row.subscriptionId
        && Boolean(candidate.startDate)
        && candidate.startDate! >= row.startDate!)
      if (replacement) return supersededRow(row, replacement)
    }
    return planSubscriptionRow(row, directory)
  })
}


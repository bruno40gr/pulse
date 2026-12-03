import Papa from 'papaparse'
import { isAttendedStatus, normalizeAttendanceStatus, parseSessionDate } from '@/lib/csv-parser'
import { ImportValidationError } from './errors'
import type {
  AttendanceEntry,
  DirectoryEnrollment,
  DirectoryStudent,
  ImportDirectory,
  ImportIssue,
  ImportSourceValues,
  PlannedRow,
} from './model'

export const ATTENDANCE_REQUIRED_HEADERS = [
  'Id',
  'Client Id',
  'Start Date',
  'Attendance',
  'Service Name',
  'Appt/Class Name',
] as const

export type AttendanceSourceRow = {
  rowNumber: number
  sourceId: string
  clientId: string
  sourceKey: string
  sessionDate: string | null
  rawStatus: string
  status: string | null
  serviceName: string
  className: string
  planName: string
  staffName: string
  values: ImportSourceValues
}

function text(value: unknown): string {
  return value == null ? '' : String(value).trim()
}

function normal(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

export function parseAttendanceCsv(csv: string): AttendanceSourceRow[] {
  const parsed = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: header => header.replace(/^\uFEFF/, '').trim(),
  })
  const headers = parsed.meta.fields || []
  const missing = ATTENDANCE_REQUIRED_HEADERS.filter(header => !headers.includes(header))
  if (missing.length) throw new ImportValidationError(`Attendance export is missing: ${missing.join(', ')}.`)
  if (parsed.errors.length) throw new ImportValidationError('Attendance export could not be parsed as CSV.')
  if (!parsed.data.length) throw new ImportValidationError('Attendance export has no data rows.')

  const seen = new Set<string>()
  return parsed.data.map((row, index) => {
    const rowNumber = index + 2
    const sourceId = text(row.Id)
    const clientId = text(row['Client Id'])
    if (!sourceId || !clientId) throw new ImportValidationError(`Attendance row ${rowNumber} is missing Id or Client Id.`)
    const sourceKey = `${sourceId.toLowerCase()}|${clientId.toLowerCase()}`
    if (seen.has(sourceKey)) throw new ImportValidationError(`Attendance row ${rowNumber} repeats Id + Client Id.`)
    seen.add(sourceKey)
    const rawStatus = text(row.Attendance)
    return {
      rowNumber,
      sourceId,
      clientId,
      sourceKey,
      sessionDate: parseSessionDate(text(row['Start Date'])),
      rawStatus,
      status: normalizeAttendanceStatus(rawStatus),
      serviceName: text(row['Service Name']),
      className: text(row['Appt/Class Name']),
      planName: text(row.Plan),
      staffName: text(row['Staff Name']),
      values: Object.fromEntries(Object.entries(row).map(([key, value]) => [key, text(value)])),
    }
  })
}

export function readAttendanceEntries(enrollment: DirectoryEnrollment): AttendanceEntry[] {
  const value = enrollment.custom_fields?.attendance
  if (!Array.isArray(value)) return []
  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const entry = item as Record<string, unknown>
    if (typeof entry.session_date !== 'string' || typeof entry.status !== 'string') return []
    return [{
      session_date: entry.session_date,
      status: entry.status,
      ...(typeof entry.source_key === 'string' ? { source_key: entry.source_key } : {}),
      ...(typeof entry.source_id === 'string' ? { source_id: entry.source_id } : {}),
      ...(typeof entry.source_client_id === 'string' ? { source_client_id: entry.source_client_id } : {}),
    }]
  })
}

function enrollmentMatchScore(row: AttendanceSourceRow, enrollment: DirectoryEnrollment): number {
  const source = [row.serviceName, row.className, row.planName].filter(Boolean).map(normal)
  const fields = [
    enrollment.instrument,
    enrollment.service_type,
    enrollment.plan_name,
    enrollment.session_name,
    typeof enrollment.custom_fields?.appointment_class_name === 'string' ? enrollment.custom_fields.appointment_class_name : '',
    typeof enrollment.custom_fields?.band_name === 'string' ? enrollment.custom_fields.band_name : '',
  ].filter((value): value is string => Boolean(value)).map(value => normal(value))
  if (!source.length || !fields.length) return 0
  let score = 0
  for (const candidate of source) {
    for (const field of fields) {
      if (!candidate || !field) continue
      if (candidate === field) score += 3
      else if (candidate.includes(field) || field.includes(candidate)) score += 1
    }
  }
  return score
}

function sourceStartMinutes(row: AttendanceSourceRow): number | null {
  const raw = row.values['Start Date']
  const match = typeof raw === 'string' ? raw.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)/i) : null
  if (!match) return null
  let hours = Number(match[1]) % 12
  if (match[3].toUpperCase() === 'PM') hours += 12
  return hours * 60 + Number(match[2])
}

function wallStartMinutes(wallStart: string): number | null {
  const match = wallStart.match(/T(\d{2}):(\d{2})/)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

function weekday(date: string): number | null {
  const parsed = new Date(`${date}T12:00:00`)
  return Number.isNaN(parsed.getTime()) ? null : parsed.getDay()
}

function scheduledEnrollment(
  tied: { enrollment: DirectoryEnrollment }[],
  row: AttendanceSourceRow,
  slots?: Map<string, { date: string; wallStart: string }[]>,
): DirectoryEnrollment | undefined {
  if (!slots || !row.sessionDate) return undefined
  const minutes = sourceStartMinutes(row)
  if (minutes == null) return undefined
  const day = weekday(row.sessionDate)
  const exact = tied.filter(({ enrollment }) => slots.get(enrollment.id)?.some(
    slot => slot.date === row.sessionDate && wallStartMinutes(slot.wallStart) === minutes,
  ))
  if (exact.length === 1) return exact[0].enrollment
  const weekly = tied.filter(({ enrollment }) => slots.get(enrollment.id)?.some(
    slot => weekday(slot.date) === day && wallStartMinutes(slot.wallStart) === minutes,
  ))
  return weekly.length === 1 ? weekly[0].enrollment : undefined
}

function matchedEnrollment(
  row: AttendanceSourceRow,
  student: DirectoryStudent,
  calendarEnrollmentIds?: Set<string>,
  calendarEnrollmentSlots?: Map<string, { date: string; wallStart: string }[]>,
): {
  enrollment?: DirectoryEnrollment
  issue?: ImportIssue
} {
  const bySourceKey = student.enrollments.filter(enrollment => readAttendanceEntries(enrollment).some(entry => entry.source_key === row.sourceKey))
  if (bySourceKey.length === 1) return { enrollment: bySourceKey[0] }
  if (bySourceKey.length > 1) return { issue: { code: 'enrollment_ambiguous', message: 'This attendance key exists on more than one enrollment.' } }
  if (student.enrollments.length === 1) return { enrollment: student.enrollments[0] }
  if (student.enrollments.length === 0) return { issue: { code: 'enrollment_not_found', message: 'This student has no enrollment to receive attendance.' } }

  const scored = student.enrollments
    .map(enrollment => ({ enrollment, score: enrollmentMatchScore(row, enrollment) }))
    .filter(item => item.score > 0)
    .sort((left, right) => right.score - left.score)
  if (scored.length === 1 || (scored.length > 1 && scored[0].score > scored[1].score)) return { enrollment: scored[0].enrollment }
  if (scored.length > 1) {
    const top = scored[0].score
    const tied = scored.filter(item => item.score === top)
    const active = tied.filter(({ enrollment }) => {
      if (enrollment.status !== 'active') return false
      const start = typeof enrollment.custom_fields?.source_start_date === 'string'
        ? enrollment.custom_fields.source_start_date
        : null
      return Boolean(row.sessionDate) && (!start || row.sessionDate! >= start)
    })
    if (active.length === 1) return { enrollment: active[0].enrollment }
    const scheduled = tied.filter(({ enrollment }) => calendarEnrollmentIds?.has(enrollment.id))
    const timed = scheduledEnrollment(tied, row, calendarEnrollmentSlots)
    if (timed) return { enrollment: timed }
    if (scheduled.length === 1) return { enrollment: scheduled[0].enrollment }
  }
  return { issue: { code: 'enrollment_ambiguous', message: 'This student has more than one possible enrollment for the attendance row.' } }
}

function mergeAttendance(existing: AttendanceEntry[], row: AttendanceSourceRow): AttendanceEntry[] {
  const next = existing.map(entry => ({ ...entry }))
  const index = next.findIndex(entry => entry.source_key === row.sourceKey)
  const entry: AttendanceEntry = {
    session_date: row.sessionDate!,
    status: row.status!,
    source_key: row.sourceKey,
    source_id: row.sourceId,
    source_client_id: row.clientId,
  }
  if (index >= 0) next[index] = { ...next[index], session_date: row.sessionDate!, status: row.status!, source_key: row.sourceKey }
  else next.push(entry)
  return next.sort((left, right) => right.session_date.localeCompare(left.session_date))
}

/** The newest attended date after the correction, not merely the newest source row. */
export function recomputeLastAttended(entries: AttendanceEntry[]): string | null {
  return entries
    .filter(entry => isAttendedStatus(entry.status))
    .map(entry => entry.session_date)
    .sort()
    .at(-1) || null
}

function reviewRow(row: AttendanceSourceRow, issue: ImportIssue): PlannedRow {
  return {
    rowNumber: row.rowNumber,
    sourceKey: row.sourceKey,
    sourceClientId: row.clientId,
    sourceSubscriptionId: null,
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

function splitName(value: string): { first: string; last: string } {
  const parts = value.trim().split(/\s+/).filter(Boolean)
  return { first: parts[0] || '', last: parts.slice(1).join(' ') }
}

function contactValue(row: AttendanceSourceRow, key: string): string {
  const value = text(row.values[key])
  return value === '-' || value === '—' ? '' : value
}

function oneOffContactPlan(row: AttendanceSourceRow): { row: PlannedRow } | { issue: ImportIssue } {
  const clientName = contactValue(row, 'Client Name')
  if (!clientName) return { issue: { code: 'client_name_required', message: 'A new one-off contact needs Client Name.' } }

  const tags = [1, 2, 3, 4, 5].map(index => contactValue(row, `Client Tags ${index}`)).join(' ')
  const oneOffText = [row.planName, row.serviceName, row.className, tags].join(' ').toLowerCase()
  if (!/(?:^|[\s_-])[aà][\s_-]?la[\s_-]?carte(?:$|[\s_-])|(?:^|[\s_-])single[\s_-]?visit(?:$|[\s_-])/.test(oneOffText)) {
    return { issue: { code: 'subscription_not_found', message: 'No Odeon student has this Client Id and this is not a one-off visit.' } }
  }

  const studentName = splitName(clientName)
  const managerName = contactValue(row, 'AccountManager 1 name')
  const manager = managerName ? splitName(managerName) : studentName
  const managerEmail = contactValue(row, 'AccountManager 1 email').toLowerCase()
  const clientEmail = contactValue(row, 'Client Email').toLowerCase()
  const holderEmail = managerEmail || clientEmail
  if (!holderEmail) return { issue: { code: 'account_holder_email_required', message: 'A new one-off contact needs an account-manager or client email.' } }

  const attendance: AttendanceEntry[] = [{
    session_date: row.sessionDate!,
    status: row.status!,
    source_key: row.sourceKey,
    source_id: row.sourceId,
    source_client_id: row.clientId,
  }]
  const planName = row.planName || `A la carte - ${row.serviceName || row.className || 'Lesson'}`
  const instrument = (row.serviceName.split(' - ')[0] || row.serviceName || 'Lesson').trim()

  return {
    row: {
      rowNumber: row.rowNumber,
      sourceKey: row.sourceKey,
      sourceClientId: row.clientId,
      sourceSubscriptionId: null,
      action: 'create_subscription',
      issues: [],
      targetPersonId: null,
      targetStudentId: null,
      targetEnrollmentId: null,
      currentValue: null,
      proposedValue: {
        family: {
          account: { name: `${managerName || clientName} (account)`, email: holderEmail },
          holder: { first_name: manager.first, last_name: manager.last, email: holderEmail, phone: contactValue(row, 'AccountManager 1 phone 1') },
          student: { first_name: studentName.first, last_name: studentName.last, email: clientEmail || null, client_status: 'member' },
        },
        status: 'ended',
        instrument,
        service_type: 'private',
        plan_name: planName,
        session_name: row.className || row.serviceName || null,
        last_attended: row.sessionDate,
        attendance,
        contact_kind: 'one_off',
        custom_fields: {
          attendance,
          source_external_id: row.clientId,
          source_plan_name: row.planName,
          source_service_name: row.serviceName,
          source_start_date: row.sessionDate,
        },
      },
      sourceValues: row.values,
    },
  }
}

export function planAttendanceRow(row: AttendanceSourceRow, directory: ImportDirectory): PlannedRow {
  if (!row.sessionDate) return reviewRow(row, { code: 'invalid_session_date', message: 'Start Date is not a valid date.' })
  if (row.rawStatus === '-' || row.rawStatus === '—') {
    const person = directory.peopleByExternalId.get(row.clientId.toLowerCase())?.[0]
    const student = person?.students[0]
    const enrollment = student ? matchedEnrollment(row, student, directory.calendarEnrollmentIds, directory.calendarEnrollmentSlots).enrollment : undefined
    return {
      rowNumber: row.rowNumber,
      sourceKey: row.sourceKey,
      sourceClientId: row.clientId,
      sourceSubscriptionId: null,
      action: 'no_change',
      issues: [],
      targetPersonId: person?.id || null,
      targetStudentId: student?.id || null,
      targetEnrollmentId: enrollment?.id || null,
      currentValue: enrollment ? { attendance: readAttendanceEntries(enrollment), last_attended: student?.last_attended || null } : null,
      proposedValue: null,
      sourceValues: row.values,
    }
  }
  if (!row.status || !['attended', 'late', 'absent', 'no_show', 'cancelled'].includes(row.status)) {
    return reviewRow(row, { code: 'unknown_attendance_status', message: `Attendance value “${row.rawStatus}” is not recognised.` })
  }

  const people = directory.peopleByExternalId.get(row.clientId.toLowerCase()) || []
  if (people.length === 0) {
    const oneOff = oneOffContactPlan(row)
    if ('issue' in oneOff) return reviewRow(row, oneOff.issue)
    return oneOff.row
  }
  if (people.length > 1) return reviewRow(row, { code: 'client_ambiguous', message: 'More than one Odeon person has this Client Id.' })
  const person = people[0]
  if (person.students.length !== 1) return reviewRow(row, { code: 'student_ambiguous', message: 'This person does not have exactly one student record.' })
  const student = person.students[0]
  const match = matchedEnrollment(row, student, directory.calendarEnrollmentIds, directory.calendarEnrollmentSlots)
  if (!match.enrollment) return reviewRow(row, match.issue || { code: 'enrollment_ambiguous', message: 'Enrollment could not be matched.' })

  const existing = readAttendanceEntries(match.enrollment)
  const nextAttendance = mergeAttendance(existing, row)
  const nextLastAttended = recomputeLastAttended(nextAttendance)
  const changed = JSON.stringify(existing) !== JSON.stringify(nextAttendance) || student.last_attended !== nextLastAttended
  return {
    rowNumber: row.rowNumber,
    sourceKey: row.sourceKey,
    sourceClientId: row.clientId,
    sourceSubscriptionId: null,
    action: changed ? 'update_attendance' : 'no_change',
    issues: [],
    targetPersonId: person.id,
    targetStudentId: student.id,
    targetEnrollmentId: match.enrollment.id,
    currentValue: { attendance: existing, last_attended: student.last_attended || null },
    proposedValue: { attendance: nextAttendance, last_attended: nextLastAttended },
    sourceValues: row.values,
  }
}

export function planAttendance(rows: AttendanceSourceRow[], directory: ImportDirectory): PlannedRow[] {
  const planned: PlannedRow[] = []
  for (const row of rows) {
    const plan = planAttendanceRow(row, directory)
    planned.push(plan)
    // A batch can contain several sessions for one student. Later rows must see
    // the earlier proposed state, or commit revalidation would flag our own work.
    if (plan.action === 'update_attendance' && plan.proposedValue && plan.targetPersonId && plan.targetStudentId && plan.targetEnrollmentId) {
      const person = directory.peopleByExternalId.get(row.clientId.toLowerCase())?.find(item => item.id === plan.targetPersonId)
      const student = person?.students.find(item => item.id === plan.targetStudentId)
      const enrollment = student?.enrollments.find(item => item.id === plan.targetEnrollmentId)
      if (student && enrollment) {
        enrollment.custom_fields = { ...(enrollment.custom_fields || {}), attendance: plan.proposedValue.attendance }
        student.last_attended = typeof plan.proposedValue.last_attended === 'string' ? plan.proposedValue.last_attended : null
      }
    }
  }
  return planned
}


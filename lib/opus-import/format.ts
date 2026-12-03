import type { ImportAction, ImportIssue, ImportRowState } from './model'

export type ReviewRowView = {
  action: ImportAction
  status: ImportRowState
  issues: ImportIssue[] | null
  current_value: Record<string, unknown> | null
  proposed_value: Record<string, unknown> | null
  source_values: Record<string, unknown> | null
}

export function importActionLabel(action: ImportAction, proposedValue?: Record<string, unknown> | null): string {
  if (action === 'update_attendance') return 'Update attendance'
  if (action === 'update_subscription') return 'Update subscription'
  if (action === 'create_subscription') return proposedValue?.contact_kind === 'one_off' ? 'New one-off contact' : 'New subscription'
  if (action === 'no_change') return 'No change'
  return 'Needs review'
}

export function importStatusLabel(status: ImportRowState): string {
  if (status === 'applied') return 'Applied'
  if (status === 'skipped') return 'No change'
  if (status === 'failed') return 'Failed'
  if (status === 'review') return 'Needs review'
  return 'Ready'
}

export function attendanceStatusLabel(value: unknown): string {
  if (value === 'attended') return 'Attended'
  if (value === 'late') return 'Late'
  if (value === 'absent') return 'Absent'
  if (value === 'no_show') return 'No show'
  if (value === 'cancelled') return 'Canceled'
  return value ? String(value) : 'No status'
}

function value(record: Record<string, unknown> | null, key: string): unknown {
  return record ? record[key] : undefined
}

function date(value: unknown): string {
  return typeof value === 'string' && value ? value : 'Not recorded'
}

function source(row: ReviewRowView, key: string): string {
  const value = row.source_values?.[key]
  return value == null ? '' : String(value)
}

export function reviewSourceLine(row: ReviewRowView): string {
  if (row.source_values?.Attendance !== undefined) {
    return [date(source(row, 'Start Date')), attendanceStatusLabel(source(row, 'Attendance').toLowerCase())].filter(Boolean).join(' · ')
  }
  return [source(row, 'Plan Name'), source(row, 'Status')].filter(Boolean).join(' · ')
}

export function reviewCurrentLine(row: ReviewRowView): string {
  if (row.action === 'create_subscription') return '—'
  if (row.action === 'update_attendance' || row.source_values?.Attendance !== undefined) {
    return `Last attended: ${date(value(row.current_value, 'last_attended'))}`
  }
  if (row.action === 'update_subscription') {
    const status = value(row.current_value, 'status')
    return `Status: ${status ? String(status) : 'Not recorded'}`
  }
  return '—'
}

export function reviewProposedLine(row: ReviewRowView): string {
  if (row.action === 'update_attendance') {
    return `Last attended: ${date(value(row.proposed_value, 'last_attended'))}`
  }
  if (row.action === 'update_subscription') {
    const status = value(row.proposed_value, 'status')
    const reason = source(row, 'Ended Reason')
    return [`Status: ${status ? String(status) : 'Not recorded'}`, reason ? `Reason: ${reason}` : ''].filter(Boolean).join(' · ')
  }
  if (row.action === 'create_subscription') {
    if (value(row.proposed_value, 'contact_kind') === 'one_off') {
      const family = value(row.proposed_value, 'family') as { student?: { first_name?: string; last_name?: string } } | undefined
      const name = [family?.student?.first_name, family?.student?.last_name].filter(Boolean).join(' ')
      return `New one-off contact${name ? ` · ${name}` : ''}`
    }
    const status = value(row.proposed_value, 'status')
    return `New ${status === 'pending' ? 'pending' : 'active'} subscription${source(row, 'Plan Name') ? ` · ${source(row, 'Plan Name')}` : ''}`
  }
  return '—'
}

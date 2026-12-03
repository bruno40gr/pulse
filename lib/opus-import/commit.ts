import { supabaseAdmin } from '@/lib/supabase/admin'
import { readAttendanceEntries } from './attendance'
import { subscriptionState } from './subscriptions'
import type { AttendanceEntry, ImportIssue } from './model'

type ImportRowRecord = {
  id: string
  action: string
  status: string
  issues: ImportIssue[] | null
  target_person_id: string | null
  target_student_id: string | null
  target_enrollment_id: string | null
  current_value: Record<string, unknown> | null
  proposed_value: Record<string, unknown> | null
  source_values: Record<string, unknown> | null
  row_number: number
  source_key: string
  source_client_id: string
  source_subscription_id: string | null
}

export type CommitImportResult = {
  status: 'committed' | 'committed_with_errors'
  summary: Record<string, number>
}

const review = (code: string, message: string): ImportIssue => ({ code, message })

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function entries(value: unknown): AttendanceEntry[] {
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

function canonical(entriesToSort: AttendanceEntry[]): string {
  return JSON.stringify([...entriesToSort].sort((left, right) =>
    (left.source_key || left.session_date).localeCompare(right.source_key || right.session_date)
    || left.session_date.localeCompare(right.session_date)
  ))
}

async function mark(row: ImportRowRecord, status: string, issues: ImportIssue[], applied = false) {
  const { error } = await supabaseAdmin
    .from('opus_import_rows')
    .update({ status, issues, applied_at: applied ? new Date().toISOString() : null })
    .eq('id', row.id)
  if (error) throw error
}


async function applyAttendance(tenantId: string, row: ImportRowRecord): Promise<'applied' | 'review'> {
  const expected = object(row.current_value)
  const proposed = object(row.proposed_value)
  if (!row.target_enrollment_id || !row.target_student_id) {
    await mark(row, 'review', [review('target_missing', 'The preview has no target enrollment.')])
    return 'review'
  }
  const { data: enrollment, error: enrollmentError } = await supabaseAdmin
    .from('enrollments')
    .select('id, student_id, custom_fields')
    .eq('tenant_id', tenantId)
    .eq('id', row.target_enrollment_id)
    .maybeSingle()
  if (enrollmentError) throw enrollmentError
  const { data: student, error: studentError } = await supabaseAdmin
    .from('students')
    .select('id, last_attended')
    .eq('tenant_id', tenantId)
    .eq('id', row.target_student_id)
    .maybeSingle()
  if (studentError) throw studentError
  if (!enrollment || !student || enrollment.student_id !== student.id) {
    await mark(row, 'review', [review('target_missing', 'The target student or enrollment no longer exists.')])
    return 'review'
  }

  const actualAttendance = readAttendanceEntries({
    id: enrollment.id, status: null, instrument: null, service_type: null, plan_name: null,
    session_name: null, instructor_person_id: null, custom_fields: object(enrollment.custom_fields),
  })
  const expectedAttendance = entries(expected.attendance)
  const actualLastAttended = typeof student.last_attended === 'string' ? student.last_attended : null
  const expectedLastAttended = typeof expected.last_attended === 'string' ? expected.last_attended : null
  if (canonical(actualAttendance) !== canonical(expectedAttendance) || actualLastAttended !== expectedLastAttended) {
    await mark(row, 'review', [review('target_changed', 'The attendance record changed after this preview. Review it again.')])
    return 'review'
  }

  const nextAttendance = entries(proposed.attendance)
  const nextLastAttended = typeof proposed.last_attended === 'string' ? proposed.last_attended : null
  const { error: updateError } = await supabaseAdmin
    .from('enrollments')
    .update({ custom_fields: { ...object(enrollment.custom_fields), attendance: nextAttendance } })
    .eq('tenant_id', tenantId)
    .eq('id', enrollment.id)
  if (updateError) throw updateError
  const { error: studentUpdateError } = await supabaseAdmin
    .from('students')
    .update({ last_attended: nextLastAttended })
    .eq('tenant_id', tenantId)
    .eq('id', student.id)
  if (studentUpdateError) throw studentUpdateError
  await mark(row, 'applied', [], true)
  return 'applied'
}

async function applySubscription(tenantId: string, row: ImportRowRecord): Promise<'applied' | 'review'> {
  if (!row.target_enrollment_id || !row.target_student_id) {
    await mark(row, 'review', [review('target_missing', 'The preview has no target enrollment.')])
    return 'review'
  }
  const expected = object(row.current_value)
  const proposed = object(row.proposed_value)
  const { data: enrollment, error } = await supabaseAdmin
    .from('enrollments')
    .select('id, student_id, status, custom_fields')
    .eq('tenant_id', tenantId)
    .eq('id', row.target_enrollment_id)
    .maybeSingle()
  if (error) throw error
  if (!enrollment || enrollment.student_id !== row.target_student_id) {
    await mark(row, 'review', [review('target_missing', 'The target subscription no longer exists.')])
    return 'review'
  }
  const actual = subscriptionState({
    id: enrollment.id, status: enrollment.status, instrument: null, service_type: null,
    plan_name: null, session_name: null, instructor_person_id: null,
    custom_fields: object(enrollment.custom_fields),
  })
  const fields = ['status', 'subscription_id', 'source_status', 'source_client_id', 'ended_at', 'ended_reason'] as const
  if (fields.some(field => actual[field] !== (expected[field] ?? null))) {
    await mark(row, 'review', [review('target_changed', 'The subscription changed after this preview. Review it again.')])
    return 'review'
  }
  const patch = object(proposed.custom_fields_patch)
  const { error: updateError } = await supabaseAdmin
    .from('enrollments')
    .update({
      status: proposed.status === 'ended' ? 'ended' : 'active',
      custom_fields: {
        ...object(enrollment.custom_fields),
        ...patch,
        ended_at: proposed.ended_at ?? null,
        ended_reason: proposed.ended_reason ?? null,
      },
    })
    .eq('tenant_id', tenantId)
    .eq('id', enrollment.id)
  if (updateError) throw updateError
  await mark(row, 'applied', [], true)
  return 'applied'
}


async function createSubscription(tenantId: string, row: ImportRowRecord): Promise<'applied' | 'review'> {
  if (!row.target_student_id || !row.source_subscription_id) {
    await mark(row, 'review', [review('target_missing', 'The preview has no target student or subscription Id.')])
    return 'review'
  }
  const { data: existing, error: existingError } = await supabaseAdmin
    .from('enrollments')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('custom_fields->>subscription_id', row.source_subscription_id)
    .maybeSingle()
  if (existingError) throw existingError
  if (existing) {
    await mark(row, 'review', [review('subscription_appeared', 'This subscription appeared in Odeon after the preview. Review it again.')])
    return 'review'
  }
  const { data: student, error: studentError } = await supabaseAdmin
    .from('students')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('id', row.target_student_id)
    .maybeSingle()
  if (studentError) throw studentError
  if (!student) {
    await mark(row, 'review', [review('target_missing', 'The target student no longer exists.')])
    return 'review'
  }
  const proposed = object(row.proposed_value)
  const { error } = await supabaseAdmin.from('enrollments').insert({
    tenant_id: tenantId,
    student_id: student.id,
    status: proposed.status === 'ended' ? 'ended' : 'active',
    instrument: typeof proposed.instrument === 'string' ? proposed.instrument : null,
    service_type: typeof proposed.service_type === 'string' ? proposed.service_type : null,
    plan_name: typeof proposed.plan_name === 'string' ? proposed.plan_name : null,
    session_name: typeof proposed.session_name === 'string' ? proposed.session_name : null,
    custom_fields: object(proposed.custom_fields),
  })
  if (error) throw error
  await mark(row, 'applied', [], true)
  return 'applied'
}


export async function commitImportBatch(input: {
  tenantId: string
  batchId: string
  approveNewEnrollments: boolean
}): Promise<CommitImportResult> {
  const { data: batch, error: batchError } = await supabaseAdmin
    .from('opus_import_batches')
    .select('id, status, summary')
    .eq('tenant_id', input.tenantId)
    .eq('id', input.batchId)
    .maybeSingle()
  if (batchError) throw batchError
  if (!batch) throw new Error('Import batch not found.')
  if (batch.status === 'committing') throw new Error('This import is already being committed.')

  const rows: ImportRowRecord[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabaseAdmin
      .from('opus_import_rows')
      .select('*')
      .eq('tenant_id', input.tenantId)
      .eq('batch_id', input.batchId)
      .order('row_number')
      .range(offset, offset + 999)
    if (error) throw error
    rows.push(...((data || []) as ImportRowRecord[]))
    if (!data || data.length < 1000) break
  }

  await supabaseAdmin.from('opus_import_batches').update({ status: 'committing' }).eq('id', input.batchId).eq('tenant_id', input.tenantId)

  const statuses = new Map<string, string>()
  for (const row of rows) {
    if (row.status === 'applied') { statuses.set(row.id, 'applied'); continue }
    if (row.action === 'review') { statuses.set(row.id, 'review'); continue }
    if (row.action === 'no_change') {
      await mark(row, 'skipped', row.issues || [])
      statuses.set(row.id, 'skipped')
      continue
    }
    if (row.action === 'create_subscription' && !input.approveNewEnrollments) {
      const issues = [...(row.issues || []), review('new_enrollment_requires_approval', 'New subscriptions need explicit admin approval.')]
      await mark(row, 'review', issues)
      statuses.set(row.id, 'review')
      continue
    }
    try {
      const result = row.action === 'update_attendance'
        ? await applyAttendance(input.tenantId, row)
        : row.action === 'update_subscription'
          ? await applySubscription(input.tenantId, row)
          : row.action === 'create_subscription'
            ? await createSubscription(input.tenantId, row)
            : 'review'
      statuses.set(row.id, result)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The change could not be applied.'
      await mark(row, 'failed', [...(row.issues || []), review('commit_failed', message)])
      statuses.set(row.id, 'failed')
    }
  }

  const statusList = rows.map(row => statuses.get(row.id) || row.status)
  const count = (status: string) => statusList.filter(value => value === status).length
  const appliedRows = rows.filter(row => statuses.get(row.id) === 'applied')
  const summary = {
    ...object(batch.summary),
    applied: appliedRows.length,
    skipped: count('skipped'),
    review: count('review'),
    failed: count('failed'),
    created_enrollments: appliedRows.filter(row => row.action === 'create_subscription').length,
    updated_attendance: appliedRows.filter(row => row.action === 'update_attendance').length,
    updated_subscriptions: appliedRows.filter(row => row.action === 'update_subscription').length,
  }
  const status = summary.failed > 0 ? 'committed_with_errors' : 'committed'
  const { error: finalError } = await supabaseAdmin
    .from('opus_import_batches')
    .update({ status, summary, committed_at: new Date().toISOString() })
    .eq('id', input.batchId)
    .eq('tenant_id', input.tenantId)
  if (finalError) throw finalError
  return { status, summary }
}


import { supabaseAdmin } from '@/lib/supabase/admin'
import { readAttendanceEntries } from './attendance'
import { calendarCancelFrom, cancelEnrollmentCalendar } from './calendar-cleanup'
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
  if (proposed.status === 'ended') {
    const cancelFrom = calendarCancelFrom(typeof proposed.ended_at === 'string' ? proposed.ended_at : null)
    if (!cancelFrom) {
      await mark(row, 'review', [...(row.issues || []), review('invalid_ended_at', 'The ended subscription has no valid end date for calendar cleanup.')])
      return 'review'
    }
    try {
      await cancelEnrollmentCalendar(tenantId, enrollment.id, cancelFrom, `Opus subscription ${row.source_subscription_id || row.source_key} ended`)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Calendar cleanup could not be confirmed.'
      await mark(row, 'review', [...(row.issues || []), review('calendar_cleanup_failed', message)])
      return 'review'
    }
  }
  const { error: updateError } = await supabaseAdmin
    .from('enrollments')
    .update({
      status: proposed.status === 'ended' ? 'ended' : proposed.status === 'pending' ? 'pending' : 'active',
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


async function createFamilySubscription(tenantId: string, row: ImportRowRecord, proposed: Record<string, unknown>): Promise<'applied' | 'review'> {
  const family = object(proposed.family)
  const account = object(family.account)
  const holder = object(family.holder)
  const student = object(family.student)
  const holderEmail = typeof holder.email === 'string' ? holder.email.trim().toLowerCase() : ''
  if (!holderEmail || typeof holder.first_name !== 'string' || !holder.first_name.trim() || typeof student.first_name !== 'string' || !student.first_name.trim()) {
    await mark(row, 'review', [review('account_holder_email_required', 'A new student needs a payer name and email to create the family account.')])
    return 'review'
  }

  const { data: existingPerson, error: existingPersonError } = await supabaseAdmin
    .from('people').select('id').eq('tenant_id', tenantId).eq('custom_fields->>external_id', row.source_client_id).maybeSingle()
  if (existingPersonError) throw existingPersonError
  if (existingPerson) {
    const { data: existingStudents, error: existingStudentsError } = await supabaseAdmin
      .from('students').select('id').eq('tenant_id', tenantId).eq('person_id', existingPerson.id).limit(2)
    if (existingStudentsError) throw existingStudentsError
    if ((existingStudents || []).length !== 1) {
      await mark(row, 'review', [review('student_ambiguous', 'The student appeared in Odeon without one resolvable student record. Review it again.')])
      return 'review'
    }
    const studentId = existingStudents[0].id as string
    const { data: existingSubscription, error: existingSubscriptionError } = await supabaseAdmin
      .from('enrollments').select('id').eq('tenant_id', tenantId)
      .eq('custom_fields->>subscription_id', String(row.source_subscription_id)).maybeSingle()
    if (existingSubscriptionError) throw existingSubscriptionError
    if (existingSubscription) {
      await mark(row, 'review', [review('subscription_appeared', 'This subscription appeared in Odeon after the preview. Review it again.')])
      return 'review'
    }
    const { error: enrollmentError } = await supabaseAdmin.from('enrollments').insert({
      tenant_id: tenantId,
      student_id: studentId,
      status: proposed.status === 'ended' ? 'ended' : proposed.status === 'pending' ? 'pending' : 'active',
      instrument: typeof proposed.instrument === 'string' ? proposed.instrument : null,
      service_type: typeof proposed.service_type === 'string' ? proposed.service_type : null,
      plan_name: typeof proposed.plan_name === 'string' ? proposed.plan_name : null,
      session_name: typeof proposed.session_name === 'string' ? proposed.session_name : null,
      custom_fields: object(proposed.custom_fields),
    })
    if (enrollmentError) throw enrollmentError
    if (typeof proposed.last_attended === 'string' && proposed.last_attended) {
      const { error } = await supabaseAdmin.from('students').update({ last_attended: proposed.last_attended }).eq('tenant_id', tenantId).eq('id', studentId)
      if (error) throw error
    }
    await mark(row, 'applied', [], true)
    return 'applied'
  }

  const { data: existingPayer, error: existingPayerError } = await supabaseAdmin
    .from('people').select('id').eq('tenant_id', tenantId).ilike('email', holderEmail).limit(2)
  if (existingPayerError) throw existingPayerError
  if ((existingPayer || []).length === 1) {
    // The export's payer column can name the student themselves. A minor must never hold the
    // family account, and no account should be created in their name, so the row is held for a
    // person to decide instead of writing a family that belongs to another household.
    const { data: payerStudent, error: payerStudentError } = await supabaseAdmin
      .from('students').select('is_minor').eq('tenant_id', tenantId).eq('person_id', existingPayer![0].id).maybeSingle()
    if (payerStudentError) throw payerStudentError
    if (payerStudent?.is_minor === true) {
      await mark(row, 'review', [review('payer_is_minor', 'The payer named in the export is a minor student, so they cannot name or hold the family account.')])
      return 'review'
    }
  }

  const { data: accounts, error: accountsError } = await supabaseAdmin
    .from('accounts').select('id').eq('tenant_id', tenantId).ilike('email', holderEmail).limit(2)
  if (accountsError) throw accountsError
  if ((accounts || []).length > 1) {
    await mark(row, 'review', [review('account_ambiguous', 'More than one family account has this payer email.')])
    return 'review'
  }
  let accountId = accounts?.[0]?.id as string | undefined
  if (!accountId) {
    const { data: createdAccount, error } = await supabaseAdmin.from('accounts').insert({
      tenant_id: tenantId,
      name: typeof account.name === 'string' && account.name.trim() ? account.name.trim() : holderEmail,
      email: holderEmail,
      phone: null,
    }).select('id').single()
    if (error || !createdAccount) throw error || new Error('Family account could not be created.')
    accountId = createdAccount.id
  }

  const { data: holders, error: holdersError } = await supabaseAdmin
    .from('people').select('id').eq('tenant_id', tenantId).ilike('email', holderEmail).limit(2)
  if (holdersError) throw holdersError
  if ((holders || []).length > 1) {
    await mark(row, 'review', [review('account_holder_ambiguous', 'More than one person has this payer email.')])
    return 'review'
  }
  let holderId = holders?.[0]?.id as string | undefined
  if (!holderId) {
    const { data: createdHolder, error } = await supabaseAdmin.from('people').insert({
      tenant_id: tenantId,
      first_name: holder.first_name,
      last_name: typeof holder.last_name === 'string' ? holder.last_name : '',
      email: holderEmail,
      phone: null,
      custom_fields: {},
    }).select('id').single()
    if (error || !createdHolder) throw error || new Error('Account holder could not be created.')
    holderId = createdHolder.id
  }

  const { data: existingHolderLink, error: holderLinkError } = await supabaseAdmin
    .from('account_holders').select('id').eq('tenant_id', tenantId).eq('account_id', accountId).eq('person_id', holderId).maybeSingle()
  if (holderLinkError) throw holderLinkError
  if (!existingHolderLink) {
    const { data: existingAccountHolders, error: existingAccountHoldersError } = await supabaseAdmin
      .from('account_holders').select('id').eq('tenant_id', tenantId).eq('account_id', accountId).limit(1)
    if (existingAccountHoldersError) throw existingAccountHoldersError
    const { error } = await supabaseAdmin.from('account_holders').insert({
      tenant_id: tenantId, account_id: accountId, person_id: holderId, relationship: 'Parent / guardian',
      is_primary: !(existingAccountHolders || []).length,
    })
    if (error) throw error
  }

  // The export names up to two account managers per family, and the payer alone is not
  // the whole family. Every named adult belongs on the account, matched by exact email
  // and then exact name — the same rule the backfill used. A manager who cannot be
  // placed is reported, never silently dropped, and never aborts the enrollment.
  const sourceName = (key: string) => typeof row.source_values?.[key] === 'string' ? (row.source_values[key] as string).trim() : ''
  const holderName = `${typeof holder.first_name === 'string' ? holder.first_name : ''} ${typeof holder.last_name === 'string' ? holder.last_name : ''}`.trim().toLowerCase()
  for (const manager of [
    { slot: 1, name: sourceName('AccountManager 1 name'), email: sourceName('AccountManager 1 email') },
    { slot: 2, name: sourceName('AccountManager 2 name'), email: sourceName('AccountManager 2 email') },
  ]) {
    if (!manager.name && !manager.email) continue
    if (manager.email && manager.email.toLowerCase() === holderEmail) continue
    if (!manager.email && manager.name.toLowerCase() === holderName) continue
    const { error: managerError } = await supabaseAdmin.rpc('ensure_family_guardian', {
      p_tenant: tenantId, p_account: accountId,
      p_name: manager.name || manager.email, p_relationship: 'Account holder',
      p_slot: manager.slot, p_email: manager.email || null, p_source: 'opus-import',
    })
    if (managerError) console.warn('[opus-import] account manager not linked', row.row_number, manager.email || manager.name, managerError.message)
  }

  const { data: createdStudent, error: studentError } = await supabaseAdmin.from('people').insert({
    tenant_id: tenantId,
    first_name: student.first_name,
    last_name: typeof student.last_name === 'string' ? student.last_name : '',
    email: typeof student.email === 'string' && student.email ? student.email : null,
    phone: null,
    custom_fields: { external_id: row.source_client_id },
  }).select('id').single()
  if (studentError || !createdStudent) throw studentError || new Error('Student could not be created.')

  const { data: studentRecord, error: studentRecordError } = await supabaseAdmin.from('students').insert({
    tenant_id: tenantId,
    person_id: createdStudent.id,
    account_id: accountId,
    client_status: typeof student.client_status === 'string' && student.client_status ? student.client_status : 'member',
  }).select('id').single()
  if (studentRecordError || !studentRecord) throw studentRecordError || new Error('Student record could not be created.')
  if (typeof proposed.last_attended === 'string' && proposed.last_attended) {
    const { error } = await supabaseAdmin.from('students').update({ last_attended: proposed.last_attended }).eq('tenant_id', tenantId).eq('id', studentRecord.id)
    if (error) throw error
  }

  const { error: linkError } = await supabaseAdmin.from('student_accounts').insert({
    // The export says who pays, never how the student is related to them. 'Dependent'
    // described the class, not the person; an unknown relationship is left unset rather
    // than guessed, and the family panel can record it when someone knows.
    student_id: studentRecord.id, account_id: accountId, relationship: null, is_primary: true, communication_enabled: true,
  })
  if (linkError) throw linkError

  const { error: enrollmentError } = await supabaseAdmin.from('enrollments').insert({
    tenant_id: tenantId,
    student_id: studentRecord.id,
    status: proposed.status === 'ended' ? 'ended' : proposed.status === 'pending' ? 'pending' : 'active',
    instrument: typeof proposed.instrument === 'string' ? proposed.instrument : null,
    service_type: typeof proposed.service_type === 'string' ? proposed.service_type : null,
    plan_name: typeof proposed.plan_name === 'string' ? proposed.plan_name : null,
    session_name: typeof proposed.session_name === 'string' ? proposed.session_name : null,
    custom_fields: object(proposed.custom_fields),
  })
  if (enrollmentError) throw enrollmentError
  await mark(row, 'applied', [], true)
  return 'applied'
}


async function createSubscription(tenantId: string, row: ImportRowRecord): Promise<'applied' | 'review'> {
  const proposed = object(row.proposed_value)
  if (proposed.family) return createFamilySubscription(tenantId, row, proposed)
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
  const { error } = await supabaseAdmin.from('enrollments').insert({
    tenant_id: tenantId,
    student_id: student.id,
    status: proposed.status === 'ended' ? 'ended' : proposed.status === 'pending' ? 'pending' : 'active',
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
    .select('id, status, summary, report_type')
    .eq('tenant_id', input.tenantId)
    .eq('id', input.batchId)
    .maybeSingle()
  if (batchError) throw batchError
  if (!batch) throw new Error('Import batch not found.')
  if (batch.status === 'committing') throw new Error('This import is already being committed.')
  // Only the newest export may be applied, even if an older review is still open
  // on someone's screen or in an older link.
  if (batch.status === 'superseded') throw new Error('This export was replaced by a newer one. Review the latest import.')
  const { data: newer, error: newerError } = await supabaseAdmin
    .from('opus_import_batches')
    .select('id')
    .eq('tenant_id', input.tenantId)
    .eq('report_type', batch.report_type)
    .eq('status', 'awaiting_review')
    .neq('id', input.batchId)
    .limit(1)
  if (newerError) throw newerError
  if (newer && newer.length) throw new Error('This export was replaced by a newer one. Review the latest import.')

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
      const issues = [...(row.issues || []), review('new_enrollment_requires_approval', 'New subscriptions and one-off contacts need explicit admin approval.')]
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
      const message = cause instanceof Error
        ? cause.message
        : cause && typeof cause === 'object' && 'message' in cause
          ? String(cause.message)
          : 'The change could not be applied.'
      const calendarBlocked = /Calendar cancellation review required/i.test(message)
      const issue = calendarBlocked
        ? review('calendar_cancellation_review_required', 'Ending this subscription would cancel scheduled lessons. Review the calendar first.')
        : review('commit_failed', message)
      await mark(row, calendarBlocked ? 'review' : 'failed', [...(row.issues || []), issue])
      statuses.set(row.id, calendarBlocked ? 'review' : 'failed')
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
    created_enrollments: appliedRows.filter(row => row.action === 'create_subscription' && object(row.proposed_value).contact_kind !== 'one_off').length,
    created_contacts: appliedRows.filter(row => object(row.proposed_value).contact_kind === 'one_off').length,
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


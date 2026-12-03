import { supabaseAdmin } from '@/lib/supabase/admin'
import { commitImportBatch, type CommitImportResult } from './commit'
import { notifyImportAdministrators } from './notify'
import { loadImportSchedule } from './schedule'

/** Rows a person must decide on are never applied automatically. These guards decide
 *  when an export looks wrong enough that even the safe rows should wait. */
export const AUTO_APPLY_MAX_REVIEW_SHARE = 0.15
export const AUTO_APPLY_MIN_REVIEW_ROWS = 3
export const AUTO_APPLY_MAX_NEW_ENROLLMENTS = 20
/** One-off contacts are rare, so a burst means the export or its labelling changed. */
export const AUTO_APPLY_MAX_NEW_CONTACTS = 5
export const AUTO_APPLY_MIN_SIZE_RATIO = 0.5
export const AUTO_APPLY_SIZE_CHECK_FLOOR = 20

export type AutoApplyOutcome =
  | { applied: true; result: CommitImportResult }
  | { applied: false; reason: 'held'; detail: string }
  | { applied: false; reason: 'not_pending' | 'missing' }

/** A truncated, mangled or surprising export is the realistic failure, so the size
 *  and ambiguity of the file are checked before anything is written. */
export function autoApplyBlocker(input: {
  total: number
  review: number
  createEnrollments: number
  createOneOffContacts: number
  previousAppliedTotal: number | null
}): string | null {
  if (input.total <= 0) return 'The export contained no rows.'
  if (input.createOneOffContacts > AUTO_APPLY_MAX_NEW_CONTACTS) {
    return `This export would create ${input.createOneOffContacts} new one-off contacts; the automatic limit is ${AUTO_APPLY_MAX_NEW_CONTACTS}.`
  }
  if (input.createEnrollments > AUTO_APPLY_MAX_NEW_ENROLLMENTS) {
    return `This export would create ${input.createEnrollments} new enrollments; the automatic limit is ${AUTO_APPLY_MAX_NEW_ENROLLMENTS}.`
  }
  if (input.review >= AUTO_APPLY_MIN_REVIEW_ROWS && input.review / input.total > AUTO_APPLY_MAX_REVIEW_SHARE) {
    return `${input.review} of ${input.total} rows need a person to decide.`
  }
  if (input.previousAppliedTotal !== null
    && input.previousAppliedTotal >= AUTO_APPLY_SIZE_CHECK_FLOOR
    && input.total < input.previousAppliedTotal * AUTO_APPLY_MIN_SIZE_RATIO) {
    return `This export has ${input.total} rows against ${input.previousAppliedTotal} in the last applied export; it looks incomplete.`
  }
  return null
}

/** Apply a staged export without a human, or hold it and say why.
 *  Approval stops being a routine step, so every run reports what it did. */
export async function autoApplyImport(input: { tenantId: string; batchId: string }): Promise<AutoApplyOutcome> {
  const { data: batch, error } = await supabaseAdmin
    .from('opus_import_batches')
    .select('id, status, report_type, row_count, summary')
    .eq('tenant_id', input.tenantId)
    .eq('id', input.batchId)
    .maybeSingle()
  if (error) throw error
  if (!batch) return { applied: false, reason: 'missing' }
  if (batch.status !== 'awaiting_review') return { applied: false, reason: 'not_pending' }

  const summary = (batch.summary || {}) as Record<string, unknown>
  const count = (key: string) => Number.isFinite(Number(summary[key])) ? Number(summary[key]) : 0
  const total = count('total') || Number(batch.row_count || 0)

  const { data: previous, error: previousError } = await supabaseAdmin
    .from('opus_import_batches')
    .select('row_count')
    .eq('tenant_id', input.tenantId)
    .eq('report_type', batch.report_type)
    .in('status', ['committed', 'committed_with_errors'])
    .order('committed_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (previousError) throw previousError

  const { count: oneOffCount, error: oneOffError } = await supabaseAdmin
    .from('opus_import_rows')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', input.tenantId)
    .eq('batch_id', input.batchId)
    .eq('action', 'create_subscription')
    .eq('proposed_value->>contact_kind', 'one_off')
  if (oneOffError) throw oneOffError
  const createOneOffContacts = typeof oneOffCount === 'number' ? oneOffCount : 0

  const blocker = autoApplyBlocker({
    total,
    review: count('review'),
    createEnrollments: Math.max(0, count('create_subscription') - createOneOffContacts),
    createOneOffContacts,
    previousAppliedTotal: typeof previous?.row_count === 'number' ? previous.row_count : null,
  })
  if (blocker) {
    await notifyImportAdministrators({
      tenantId: input.tenantId,
      reason: 'import.held',
      entityType: 'opus_import_batch',
      entityId: input.batchId,
      title: 'Opus1 import held',
      body: `${blocker} Nothing was applied.`,
      deduplicationKey: `import.held:${input.batchId}`,
    })
    return { applied: false, reason: 'held', detail: blocker }
  }

  // Safe rows only: rows the planner marked for review are never applied.
  const result = await commitImportBatch({ tenantId: input.tenantId, batchId: input.batchId, approveNewEnrollments: true })
  const applied = Number(result.summary.applied || 0)
  const review = Number(result.summary.review || 0)
  await notifyImportAdministrators({
    tenantId: input.tenantId,
    reason: 'import.applied',
    entityType: 'opus_import_batch',
    entityId: input.batchId,
    title: review ? 'Opus1 import applied, some rows held' : 'Opus1 import applied',
    body: `${applied} change${applied === 1 ? '' : 's'} applied${review ? `, ${review} row${review === 1 ? '' : 's'} left for review` : ''}.`,
    deduplicationKey: `import.applied:${input.batchId}`,
  })
  return { applied: true, result }
}

/** Unattended apply is a tenant setting. A failure here never fails an upload:
 *  the export is already staged, so report it instead of losing the batch. */
export async function attemptAutoApply(tenantId: string, batchId: string): Promise<AutoApplyOutcome | null> {
  try {
    const schedule = await loadImportSchedule(tenantId)
    if (!schedule.autoApply) return null
    return await autoApplyImport({ tenantId, batchId })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Automatic apply failed.'
    try {
      await notifyImportAdministrators({
        tenantId,
        reason: 'import.held',
        entityType: 'opus_import_batch',
        entityId: batchId,
        title: 'Opus1 import could not be applied',
        body: `${detail} The export is staged and unchanged.`,
        deduplicationKey: `import.held:${batchId}`,
      })
    } catch { /* Reporting is best effort; the staged batch remains. */ }
    return { applied: false, reason: 'held', detail }
  }
}

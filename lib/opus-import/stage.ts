import { supabaseAdmin } from '@/lib/supabase/admin'
import { parseAttendanceCsv, planAttendance } from './attendance'
import { loadImportDirectory } from './directory'
import { parseSubscriptionCsv, planSubscriptions } from './subscriptions'
import { summarize, type ImportReportType, type PlannedRow } from './model'

export type StageImportInput = {
  tenantId: string
  tokenId: string
  reportType: ImportReportType
  fileName: string
  fileSha256: string
  csv: string
}

export type StageImportResult = {
  batchId: string
  status: 'awaiting_review'
  reportType: ImportReportType
  summary: ReturnType<typeof summarize>
}

export type ExistingImportBatch = {
  batchId: string
  status: string
  reportType: ImportReportType
  summary: Record<string, unknown>
  createdAt: string
  committedAt: string | null
}

/** A repeated file is a no-op, not another batch. Failed batches may be retried. */
export async function findExistingImportBatch(input: {
  tenantId: string
  reportType: ImportReportType
  fileSha256: string
}): Promise<ExistingImportBatch | null> {
  const { data, error } = await supabaseAdmin
    .from('opus_import_batches')
    .select('id, status, report_type, summary, created_at, committed_at')
    .eq('tenant_id', input.tenantId)
    .eq('report_type', input.reportType)
    .eq('file_sha256', input.fileSha256)
    .in('status', ['staging', 'awaiting_review', 'committing', 'committed', 'committed_with_errors'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return {
    batchId: data.id as string,
    status: String(data.status),
    reportType: data.report_type as ImportReportType,
    summary: (data.summary || {}) as Record<string, unknown>,
    createdAt: String(data.created_at),
    committedAt: typeof data.committed_at === 'string' ? data.committed_at : null,
  }
}

function rowRecord(row: PlannedRow) {
  return {
    row_number: row.rowNumber,
    source_key: row.sourceKey,
    source_client_id: row.sourceClientId,
    source_subscription_id: row.sourceSubscriptionId,
    action: row.action,
    status: row.action === 'review' ? 'review' : 'pending',
    issues: row.issues,
    target_person_id: row.targetPersonId,
    target_student_id: row.targetStudentId,
    target_enrollment_id: row.targetEnrollmentId,
    current_value: row.currentValue,
    proposed_value: row.proposedValue,
    source_values: row.sourceValues,
  }
}

/** Stage only. No contact, enrollment, student, account or message is written here. */
export async function stageImport(input: StageImportInput): Promise<StageImportResult> {
  const rows = input.reportType === 'attendance'
    ? planAttendance(parseAttendanceCsv(input.csv), await loadImportDirectory(input.tenantId))
    : planSubscriptions(parseSubscriptionCsv(input.csv), await loadImportDirectory(input.tenantId))
  const summary = summarize(rows)

  const { data: batch, error: batchError } = await supabaseAdmin
    .from('opus_import_batches')
    .insert({
      tenant_id: input.tenantId,
      report_type: input.reportType,
      status: 'awaiting_review',
      file_name: input.fileName,
      file_sha256: input.fileSha256,
      row_count: rows.length,
      summary,
      uploaded_by_token_id: input.tokenId,
    })
    .select('id')
    .single()
  if (batchError || !batch) throw batchError || new Error('Import batch could not be saved.')

  for (let offset = 0; offset < rows.length; offset += 200) {
    const { error } = await supabaseAdmin
      .from('opus_import_rows')
      .insert(rows.slice(offset, offset + 200).map(row => ({
        tenant_id: input.tenantId,
        batch_id: batch.id,
        ...rowRecord(row),
      })))
    if (error) {
      await supabaseAdmin.from('opus_import_batches').update({ status: 'failed', summary: { ...summary, stage_error: error.message } }).eq('id', batch.id)
      throw error
    }
  }

  return { batchId: batch.id, status: 'awaiting_review', reportType: input.reportType, summary }
}

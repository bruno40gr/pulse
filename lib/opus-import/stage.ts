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

import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { requireImportAdministrator } from '@/lib/opus-import/admin-access'
import { attemptAutoApply } from '@/lib/opus-import/auto-apply'
import { ImportRequestError, ImportValidationError } from '@/lib/opus-import/errors'
import { authenticateImportRunner } from '@/lib/opus-import/runner-auth'
import { findExistingImportBatch, stageImport, supersedeImportBatches } from '@/lib/opus-import/stage'

export const runtime = 'nodejs'
export const maxDuration = 300
const headers = { 'Cache-Control': 'private, no-store' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

export async function GET(request: Request) {
  const access = await requireImportAdministrator(request)
  if (!access.ok) return json({ error: access.error }, access.status)
  try {
    const { data, error } = await supabaseAdmin
      .from('opus_import_batches')
      .select('id, report_type, status, file_name, row_count, summary, uploaded_by_token_id, created_at, committed_at')
      .eq('tenant_id', access.tenantId)
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) throw error
    const batches = data || []
    const tokenIds = [...new Set(batches.map(batch => batch.uploaded_by_token_id).filter(Boolean))]
    const tokenLabels = new Map<string, string>()
    if (tokenIds.length) {
      const { data: tokens, error: tokenError } = await supabaseAdmin
        .from('opus_import_runner_tokens')
        .select('id, label')
        .eq('tenant_id', access.tenantId)
        .in('id', tokenIds)
      if (tokenError) throw tokenError
      for (const token of tokens || []) tokenLabels.set(token.id, token.label)
    }
    return json({
      batches: batches.map(batch => {
        const label = tokenLabels.get(batch.uploaded_by_token_id) || ''
        const source = !batch.uploaded_by_token_id ? 'browser'
          : label.startsWith('agent-connection:') ? 'connection'
            : label.startsWith('agent-link:') ? 'link'
              : 'manual'
        return {
          id: batch.id,
          report_type: batch.report_type,
          status: batch.status,
          file_name: batch.file_name,
          row_count: batch.row_count,
          summary: batch.summary,
          created_at: batch.created_at,
          committed_at: batch.committed_at,
          source,
        }
      }),
    })
  } catch {
    return json({ error: 'Import batches could not be loaded.' }, 503)
  }
}

export async function POST(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'multipart/form-data') {
    return json({ error: 'Upload a CSV as multipart form data.' }, 415)
  }

  // A runner token keeps working exactly as before. Otherwise this is a signed-in
  // Owner/Admin upload from the Imports page, which carries no token at all.
  const runner = await authenticateImportRunner(request)
  let uploader: { tenantId: string; tokenId: string | null }
  if (runner) {
    uploader = { tenantId: runner.tenantId, tokenId: runner.tokenId }
  } else {
    const access = await requireImportAdministrator(request)
    if (!access.ok) return json({ error: 'A valid import runner token, or an Owner or Admin session, is required.' }, 401)
    const origin = request.headers.get('origin')
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
      return json({ error: 'Cross-origin uploads are not allowed.' }, 403)
    }
    uploader = { tenantId: access.tenantId, tokenId: null }
  }

  try {
    const form = await request.formData()
    const reportType = String(form.get('report_type') || '')
    if (reportType !== 'attendance' && reportType !== 'subscriptions') {
      throw new ImportRequestError('Choose attendance or subscriptions.', 400)
    }
    const file = form.get('file')
    if (!file || typeof file !== 'object' || !('arrayBuffer' in file) || !('name' in file)) {
      throw new ImportRequestError('Choose a CSV file.', 400)
    }
    const upload = file as File
    if (!upload.name.toLowerCase().endsWith('.csv')) throw new ImportRequestError('Only CSV exports are accepted.', 415)
    if (upload.size > 8 * 1024 * 1024) throw new ImportRequestError('The CSV is larger than 8 MB.', 413)
    const csv = await upload.text()
    if (!csv.trim()) throw new ImportRequestError('The CSV is empty.', 422)
    const fileSha256 = createHash('sha256').update(csv).digest('hex')

    // The same file, from either uploader, is one batch and one decision.
    const existing = await findExistingImportBatch({ tenantId: uploader.tenantId, reportType, fileSha256 })
    if (existing) {
      if (existing.status === 'awaiting_review') {
        try {
          await supersedeImportBatches({ tenantId: uploader.tenantId, reportType, keepBatchId: existing.batchId })
        } catch { /* The batch is already staged correctly. */ }
      }
      const applied = existing.status === 'awaiting_review' ? await attemptAutoApply(uploader.tenantId, existing.batchId) : null
      return json({ batch_id: existing.batchId, status: existing.status, report_type: existing.reportType, summary: existing.summary, duplicate: true, auto_apply: applied })
    }

    const staged = await stageImport({
      tenantId: uploader.tenantId,
      tokenId: uploader.tokenId,
      reportType,
      fileName: upload.name.replace(/[\\/]/g, '_').slice(0, 255),
      fileSha256,
      csv,
    })
    const applied = await attemptAutoApply(uploader.tenantId, staged.batchId)
    return json({ batch_id: staged.batchId, status: staged.status, report_type: staged.reportType, summary: staged.summary, duplicate: false, auto_apply: applied }, 201)
  } catch (error) {
    if (error instanceof ImportValidationError || error instanceof ImportRequestError) {
      return json({ error: error.message, code: error.code }, error.status)
    }
    return json({ error: 'The CSV could not be staged. Check the export and try again.' }, 500)
  }
}

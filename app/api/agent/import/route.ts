import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authenticateAgentConnection, authenticateAgentLink, consumeAgentLink, touchAgentConnection } from '@/lib/opus-import/agent-links'
import { attemptAutoApply } from '@/lib/opus-import/auto-apply'
import { ImportRequestError, ImportValidationError } from '@/lib/opus-import/errors'
import { findExistingImportBatch, stageImport, supersedeImportBatches } from '@/lib/opus-import/stage'

export const runtime = 'nodejs'
export const maxDuration = 300
const headers = { 'Cache-Control': 'private, no-store' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

function token(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : ''
}

function bearer(request: Request): string {
  const value = request.headers.get('authorization') || ''
  return value.toLowerCase().startsWith('bearer ') ? value.slice(7).trim() : ''
}

export async function POST(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'multipart/form-data') {
    return json({ error: 'Upload a CSV.' }, 415)
  }

  try {
    const form = await request.formData()
    const authorization = bearer(request)
    let credential: { tokenId: string; tenantId: string; reportType: 'attendance' | 'subscriptions'; mode: 'connection' | 'link' }
    if (authorization) {
      const connection = await authenticateAgentConnection(authorization)
      if (!connection.ok) return json({ error: 'Agent connection is invalid or revoked.' }, 401)
      credential = { ...connection, mode: 'connection' }
    } else {
      const link = await authenticateAgentLink(token(form.get('token')))
      if (!link.ok) {
        return link.reason === 'expired'
          ? json({ error: 'This upload link has expired. Ask an admin for a new one.' }, 410)
          : json({ error: 'This upload link is no longer valid.' }, 404)
      }
      credential = { ...link, mode: 'link' }
    }

    const file = form.get('file')
    if (!file || typeof file !== 'object' || !('arrayBuffer' in file) || !('name' in file)) {
      return json({ error: 'Choose a CSV file.' }, 400)
    }
    const upload = file as File
    if (!upload.name.toLowerCase().endsWith('.csv')) return json({ error: 'Only CSV exports are accepted.' }, 415)
    if (upload.size > 8 * 1024 * 1024) return json({ error: 'The CSV is larger than 8 MB.' }, 413)
    const csv = await upload.text()
    if (!csv.trim()) return json({ error: 'The CSV is empty.' }, 422)
    const fileSha256 = createHash('sha256').update(csv).digest('hex')

    const existing = await findExistingImportBatch({
      tenantId: credential.tenantId,
      reportType: credential.reportType,
      fileSha256,
    })
    if (existing) {
      // A retried upload still promotes its own batch over older pending exports.
      if (existing.status === 'awaiting_review') {
        try {
          await supersedeImportBatches({ tenantId: credential.tenantId, reportType: credential.reportType, keepBatchId: existing.batchId })
        } catch { /* The batch is already staged correctly. */ }
      }
      const applied = existing.status === 'awaiting_review'
        ? await attemptAutoApply(credential.tenantId, existing.batchId)
        : null
      if (credential.mode === 'connection') {
        try { await touchAgentConnection(credential.tokenId) } catch { /* The batch is already safely staged. */ }
      }
      return json({
        batch_id: existing.batchId,
        status: existing.status,
        report_type: existing.reportType,
        summary: existing.summary,
        duplicate: true,
        mode: credential.mode,
        auto_apply: applied,
      })
    }

    const staged = await stageImport({
      tenantId: credential.tenantId,
      tokenId: credential.tokenId,
      reportType: credential.reportType,
      fileName: upload.name.replace(/[\\/]/g, '_').slice(0, 255),
      fileSha256,
      csv,
    })

    const applied = await attemptAutoApply(credential.tenantId, staged.batchId)

    if (credential.mode === 'connection') {
      try { await touchAgentConnection(credential.tokenId) } catch { /* Staging already succeeded. */ }
      return json({
        batch_id: staged.batchId,
        status: staged.status,
        report_type: staged.reportType,
        summary: staged.summary,
        duplicate: false,
        mode: credential.mode,
        auto_apply: applied,
      }, 201)
    }

    let consumed = false
    try {
      consumed = await consumeAgentLink(credential.tokenId)
    } catch {
      await supabaseAdmin.from('opus_import_batches').delete().eq('id', staged.batchId).eq('tenant_id', credential.tenantId)
      return json({ error: 'The upload could not be completed. Ask an admin for a new link.' }, 503)
    }
    if (!consumed) {
      await supabaseAdmin.from('opus_import_batches').delete().eq('id', staged.batchId).eq('tenant_id', credential.tenantId)
      return json({ error: 'This upload link was already used or expired. Ask an admin for a new one.' }, 409)
    }

    return json({
      batch_id: staged.batchId,
      status: staged.status,
      report_type: staged.reportType,
      summary: staged.summary,
      duplicate: false,
      mode: credential.mode,
      auto_apply: applied,
    }, 201)
  } catch (error) {
    if (error instanceof ImportValidationError || error instanceof ImportRequestError) {
      return json({ error: error.message, code: error.code }, error.status)
    }
    return json({ error: 'The CSV could not be staged. Check the export and try again.' }, 500)
  }
}

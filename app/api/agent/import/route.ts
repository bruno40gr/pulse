import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authenticateAgentLink, consumeAgentLink } from '@/lib/opus-import/agent-links'
import { ImportRequestError, ImportValidationError } from '@/lib/opus-import/errors'
import { stageImport } from '@/lib/opus-import/stage'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

function token(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : ''
}

export async function POST(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'multipart/form-data') {
    return json({ error: 'Upload a CSV.' }, 415)
  }

  try {
    const form = await request.formData()
    const link = await authenticateAgentLink(token(form.get('token')))
    if (!link.ok) {
      return link.reason === 'expired'
        ? json({ error: 'This upload link has expired. Ask an admin for a new one.' }, 410)
        : json({ error: 'This upload link is no longer valid.' }, 404)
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

    const staged = await stageImport({
      tenantId: link.tenantId,
      tokenId: link.tokenId,
      reportType: link.reportType,
      fileName: upload.name.replace(/[\\/]/g, '_').slice(0, 255),
      fileSha256: createHash('sha256').update(csv).digest('hex'),
      csv,
    })

    let consumed = false
    try {
      consumed = await consumeAgentLink(link.tokenId)
    } catch {
      await supabaseAdmin.from('opus_import_batches').delete().eq('id', staged.batchId).eq('tenant_id', link.tenantId)
      return json({ error: 'The upload could not be completed. Ask an admin for a new link.' }, 503)
    }
    if (!consumed) {
      await supabaseAdmin.from('opus_import_batches').delete().eq('id', staged.batchId).eq('tenant_id', link.tenantId)
      return json({ error: 'This upload link was already used or expired. Ask an admin for a new one.' }, 409)
    }

    return json({
      batch_id: staged.batchId,
      status: staged.status,
      report_type: staged.reportType,
      summary: staged.summary,
    }, 201)
  } catch (error) {
    if (error instanceof ImportValidationError || error instanceof ImportRequestError) {
      return json({ error: error.message, code: error.code }, error.status)
    }
    return json({ error: 'The CSV could not be staged. Check the export and try again.' }, 500)
  }
}

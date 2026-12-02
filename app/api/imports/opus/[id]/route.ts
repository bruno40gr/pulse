import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authenticateImportRunner } from '@/lib/opus-import/runner-auth'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const runner = await authenticateImportRunner(request)
  if (!runner) return NextResponse.json({ error: 'A valid import runner token is required.' }, { status: 401, headers })
  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'Import batch not found.' }, { status: 404, headers })
  }
  try {
    const { data, error } = await supabaseAdmin
      .from('opus_import_batches')
      .select('id, report_type, status, row_count, summary, created_at, committed_at')
      .eq('tenant_id', runner.tenantId)
      .eq('id', id)
      .eq('uploaded_by_token_id', runner.tokenId)
      .maybeSingle()
    if (error) throw error
    if (!data) return NextResponse.json({ error: 'Import batch not found.' }, { status: 404, headers })
    return NextResponse.json({
      batch_id: data.id,
      report_type: data.report_type,
      status: data.status,
      row_count: data.row_count,
      summary: data.summary,
      created_at: data.created_at,
      committed_at: data.committed_at,
    }, { headers })
  } catch {
    return NextResponse.json({ error: 'Import status could not be loaded.' }, { status: 503, headers })
  }
}

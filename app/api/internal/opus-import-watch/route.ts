import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { loadImportSchedule } from '@/lib/opus-import/schedule'
import { checkImportSilence, type ImportSilence } from '@/lib/opus-import/watch'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Scheduled check: an enabled import schedule with no upload since its last due run
 *  notifies Owner/Admin once. Never uploads, approves or commits anything. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  const authorization = request.headers.get('authorization') || ''
  const expected = `Bearer ${secret}`
  if (!secret || secret.length < 32 || Buffer.byteLength(authorization) !== Buffer.byteLength(expected)
    || !timingSafeEqual(Buffer.from(authorization), Buffer.from(expected))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const { data, error } = await supabaseAdmin
      .from('opus_import_schedules')
      .select('tenant_id')
      .eq('enabled', true)
    if (error) throw error
    const results: (ImportSilence | { tenantId: string; error: string })[] = []
    for (const row of data || []) {
      const tenantId = row.tenant_id as string
      try {
        results.push(await checkImportSilence(tenantId, await loadImportSchedule(tenantId)))
      } catch {
        results.push({ tenantId, error: 'Silence check failed.' })
      }
    }
    return NextResponse.json({
      checked: results.length,
      late: results.filter(result => 'late' in result && result.late).length,
      results,
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    console.error('[opus-import-watch] failed; operator review required')
    return NextResponse.json({ error: 'Import silence check failed.' }, { status: 503 })
  }
}
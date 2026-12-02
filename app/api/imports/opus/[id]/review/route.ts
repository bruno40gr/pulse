import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { requireImportAdministrator } from '@/lib/opus-import/admin-access'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store' }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireImportAdministrator(request)
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })
  const { id } = await params
  if (!uuid.test(id)) return NextResponse.json({ error: 'Import batch not found.' }, { status: 404, headers })
  try {
    const { data: batch, error: batchError } = await supabaseAdmin
      .from('opus_import_batches')
      .select('id, report_type, status, file_name, row_count, summary, created_at, committed_at')
      .eq('tenant_id', access.tenantId)
      .eq('id', id)
      .maybeSingle()
    if (batchError) throw batchError
    if (!batch) return NextResponse.json({ error: 'Import batch not found.' }, { status: 404, headers })
    const { data: rows, error: rowsError } = await supabaseAdmin
      .from('opus_import_rows')
      .select('id, row_number, source_key, source_client_id, source_subscription_id, action, status, issues, target_person_id, target_student_id, target_enrollment_id, current_value, proposed_value, source_values, applied_at')
      .eq('tenant_id', access.tenantId)
      .eq('batch_id', id)
      .order('row_number')
    if (rowsError) throw rowsError
    const personIds = [...new Set((rows || []).map(row => row.target_person_id).filter((id): id is string => typeof id === 'string'))]
    const names = new Map<string, string>()
    for (let offset = 0; offset < personIds.length; offset += 100) {
      const { data: people, error: peopleError } = await supabaseAdmin
        .from('people')
        .select('id, first_name, last_name')
        .eq('tenant_id', access.tenantId)
        .in('id', personIds.slice(offset, offset + 100))
      if (peopleError) throw peopleError
      for (const person of people || []) names.set(person.id, `${person.first_name || ''} ${person.last_name || ''}`.trim())
    }
    return NextResponse.json({
      batch,
      rows: (rows || []).map(row => ({ ...row, target_name: row.target_person_id ? names.get(row.target_person_id) || null : null })),
    }, { headers })
  } catch {
    return NextResponse.json({ error: 'Import review could not be loaded.' }, { status: 503, headers })
  }
}

import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { enrollmentDraftRow } from '@/lib/enrollment/enrollment-draft-rows'

/**
 * The enrolments in progress. A draft is already resumable by id; this is the list that makes the
 * process visible, so staff can pick one up instead of hunting for the link that started it.
 */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffRead, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })

  const { data, error } = await supabaseAdmin
    .from('native_enrollment_drafts')
    .select('id,revision,updated_at,record')
    .eq('tenant_id', access.tenantId)
    .order('updated_at', { ascending: false })
    .limit(100)
  if (error) return NextResponse.json({ error: 'Enrolment drafts are unavailable. Check the native enrolment migration.' }, { status: 503 })

  const rows = (data || []).map(row => enrollmentDraftRow({
    id: String(row.id),
    revision: Number(row.revision),
    updated_at: row.updated_at,
    record: row.record,
  }))
  return NextResponse.json({ drafts: rows }, { headers: { 'Cache-Control': 'private, no-store' } })
}

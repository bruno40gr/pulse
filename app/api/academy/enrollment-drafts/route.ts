import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { enrollmentDraftRow } from '@/lib/enrollment/enrollment-draft-rows'

/**
 * The enrolments in progress. A draft is already resumable by id; this is the list that makes the
 * process visible, so staff can pick one up instead of hunting for the link that started it.
 *
 * It reads through a security-definer function because the drafts table is closed to the application
 * role - the same rule the enrolment gateway follows.
 */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })

  const context = access.context
  if (!context) return NextResponse.json({ error: 'Choose one school.' }, { status: 400 })

  const { data, error } = await supabaseAdmin.rpc('native_enrollment_drafts_list', {
    p_tenant: access.tenantId,
    p_actor: context.membershipId,
    p_auth_source: context.authSource,
  })
  if (error) {
    // P0001 is the gateway's way of refusing; anything else is storage trouble.
    if (error.code === 'P0001') return NextResponse.json({ error: 'Enrolments are only available to members of this school.' }, { status: 403 })
    return NextResponse.json({ error: 'Enrolment drafts are unavailable. Check the native enrolment drafts migration.' }, { status: 503 })
  }

  const rows = (Array.isArray(data) ? data : []).map(row => enrollmentDraftRow({
    id: String(row.id),
    revision: Number(row.revision),
    updated_at: row.updated_at,
    record: row.record,
  }))
  return NextResponse.json({ drafts: rows }, { headers: { 'Cache-Control': 'private, no-store' } })
}

/** Discarding an enrollment. Any member of the school may remove one, as agreed with its owner. */
export async function DELETE(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })

  const context = access.context
  if (!context) return NextResponse.json({ error: 'Choose one school.' }, { status: 400 })

  const id = new URL(request.url).searchParams.get('draft_id') || ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'That enrollment is not in this school.' }, { status: 400 })
  }

  const { error } = await supabaseAdmin.rpc('native_enrollment_draft_delete', {
    p_tenant: access.tenantId,
    p_actor: context.membershipId,
    p_auth_source: context.authSource,
    p_draft_id: id,
  })
  if (error) {
    if (error.code === 'P0001') return NextResponse.json({ error: 'Enrolments are only available to members of this school.' }, { status: 403 })
    return NextResponse.json({ error: 'That enrollment could not be discarded.' }, { status: 503 })
  }

  return new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'private, no-store' } })
}



import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { validAcademyWorkspace } from '@/beta-source/lib/academy-workspace-storage'
import { demoEnvironmentActive } from '@/lib/demo-environment'
import { linkConfiguredTeachers } from './link'

export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffRead, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  const { data, error } = await supabaseAdmin.from('academy_workspaces').select('revision,state').eq('tenant_id', access.tenantId).maybeSingle()
  if (error) return NextResponse.json({ error: 'School storage is unavailable. Check the academy workspace migration.' }, { status: 503 })
  return NextResponse.json(data || { revision: 0, state: null }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PUT(request: Request) {
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.json({ error: 'Cross-origin settings writes are not allowed.' }, { status: 403 })
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffManage, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  const raw = await request.text()
  if (raw.length > 8_000_000) return NextResponse.json({ error: 'School workspace is too large.' }, { status: 413 })
  let body
  try { body = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Invalid school workspace.' }, { status: 400 }) }
  if (!Number.isSafeInteger(body?.revision) || body.revision < 0 || body.revision >= Number.MAX_SAFE_INTEGER || !validAcademyWorkspace(body.state)) return NextResponse.json({ error: 'Invalid school workspace or revision.' }, { status: 400 })
  // The fictional sandbox must never be imported into a real account by autosave.
  if (body.state.snapshot.data.demoSchool && !demoEnvironmentActive()) return NextResponse.json({ error: 'Sample school records cannot be saved into a live school account.' }, { status: 400 })
  // A configured teacher adopts its staff identity before the save, so hours can attach.
  body.state = await linkConfiguredTeachers(access, body.state)
  // Settings authority and the revision comparison must happen under the same DB lock.
  // Never fall back to the unguarded writer if the additive migration is unavailable.
  const { data, error } = await supabaseAdmin.rpc('save_authorized_academy_workspace', { p_tenant: access.tenantId, p_actor: access.context!.membershipId, p_auth_source: access.context!.authSource, p_revision: body.revision, p_state: body.state })
  if (error?.code === '42501') return NextResponse.json({ error: 'You do not have permission to save these school changes.' }, { status: 403 })
  if (error?.code === 'P0001') return NextResponse.json({ error: 'School changes were not saved. Review existing lessons, staff availability and room settings before retrying.' }, { status: 422 })
  if (error) return NextResponse.json({ error: 'School changes could not be saved. Check the academy workspace migration.' }, { status: 503 })
  if (data?.conflict) return NextResponse.json({ error: 'Another staff member changed this school. Reload before making further changes.' }, { status: 409 })
  if (!Number.isSafeInteger(data?.revision) || data.revision !== body.revision + 1) return NextResponse.json({ error: 'School changes could not be confirmed. Reload before making further changes.' }, { status: 503 })
  return NextResponse.json(data)
}
import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { operationalSchoolSettings } from '@/lib/operational-school-settings'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

/** Shared saved onboarding settings, not a sample-store or booking authority. */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffRead, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  if (process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true') return reply({ error: 'Not found.' }, 404)
  const params = new URL(request.url).searchParams
  if ([...params.keys()].some(key => key !== 'tenant') || params.getAll('tenant').length > 1) return reply({ error: 'Invalid settings request.' }, 400)
  try {
    const { data, error } = await supabaseAdmin.from('academy_workspaces').select('revision,state').eq('tenant_id', access.tenantId).maybeSingle()
    if (error) return reply({ error: 'Saved school onboarding settings are unavailable.' }, 503)
    return reply({ settings: operationalSchoolSettings(data?.state ?? null, data?.revision ?? 0) })
  } catch { return reply({ error: 'Saved school onboarding settings require review.' }, 503) }
}
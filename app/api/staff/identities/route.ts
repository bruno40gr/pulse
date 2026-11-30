import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { readNativeInstructors } from '@/lib/school-native-instructors'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

/**
 * The school's own staff identities, for linking a configured teacher to a real person.
 * Read-only: no settings, availability or membership values are changed here.
 */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  if (access.context?.roleKey !== 'owner') return reply({ error: 'School staff identities require the account owner.' }, 403)
  const params = new URL(request.url).searchParams
  if ([...params.keys()].some(key => key !== 'tenant') || params.getAll('tenant').length > 1) return reply({ error: 'Invalid request.' }, 400)
  const { data, error } = await supabaseAdmin.rpc('operational_onboarding_gateway', {
    p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource, p_action: 'read',
  })
  if (error || !data) return reply({ error: 'School staff identities are unavailable.' }, 503)
  try {
    // Gateway identities only; a display name is never used to infer a person.
    return reply({ instructors: readNativeInstructors(data.instructors) })
  } catch (cause) {
    return reply({ error: cause instanceof Error ? cause.message : 'School staff identities require review.' }, 422)
  }
}

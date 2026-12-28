import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'

const reply = (body: unknown, status: number) => Response.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' },
})

export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  const actor = access.context
  if (actor?.roleKey !== 'owner' || actor.authSource !== 'supabase' || !actor.membershipId)
    return reply({ error: 'Owner access required.' }, 403)
  const tenant = new URL(request.url).searchParams.getAll('tenant')
  if (tenant.length !== 1 || tenant[0] !== access.tenantId) return reply({ error: 'Choose one school.' }, 400)
  const { data, error } = await supabaseAdmin.rpc('school_opus_terms', {
    p_tenant: access.tenantId, p_actor: actor.membershipId, p_auth_source: actor.authSource,
  })
  if (error || !Array.isArray(data)) return reply({ error: 'Acceptance history unavailable.' }, 503)
  return reply({ records: data }, 200)
}

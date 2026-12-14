import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { uuidPattern } from '@/lib/website-content'
import { contentAccess, contentJson, limitedBody } from '@/lib/website-content-server'

export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.tenantSettingsManage })
  // Flyer AI usage is our provider spend, not the school's data. Owner only.
  if (access.ok && access.context?.roleKey !== 'owner') return contentJson({ error: 'Owner access required.' }, 403)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  const { data, error } = await supabaseAdmin.rpc('headliner_ai_monthly_usage', { p_tenant: access.tenantId })
  if (error || !data) return contentJson({ error: 'Flyer AI usage could not be loaded.' }, 503)
  return contentJson(data)
}

export async function POST(request: Request) {
  const access = await contentAccess(request, true)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  let draftId: string
  try {
    const input = JSON.parse((await limitedBody(request, 1000)).toString())
    if (typeof input?.draftId !== 'string' || !uuidPattern.test(input.draftId)) throw new Error()
    draftId = input.draftId
  } catch { return contentJson({ error: 'Choose a valid flyer.' }, 400) }

  const { error } = await supabaseAdmin.from('headliner_flyer_first_exports').upsert({
    tenant_id: access.tenantId, draft_id: draftId,
  }, { onConflict: 'tenant_id,draft_id', ignoreDuplicates: true })
  if (error) return contentJson({ error: 'The flyer export could not be recorded.' }, 503)
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'private, no-store' } })
}

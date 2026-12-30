import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { PERMISSIONS } from '@/lib/permissions'
import { resolveMembershipRequestContext } from '@/lib/request-context'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { DEFAULT_TENANT } from '@/lib/tenant'
import { loginMatchesMembership } from '@/lib/membership-logins'

function requestCookies(request: Request) {
  const cookieHeader = request.headers.get('cookie') || ''
  return cookieHeader.split(';').map(part => part.trim()).filter(Boolean).map(part => {
    const separatorIndex = part.indexOf('=')
    return {
      name: separatorIndex < 0 ? part : part.slice(0, separatorIndex),
      value: separatorIndex < 0 ? '' : decodeURIComponent(part.slice(separatorIndex + 1)),
    }
  })
}

export async function GET(request: Request) {
  try {
    const tenantId = new URL(request.url).searchParams.get('tenant') || DEFAULT_TENANT
    const result = await resolveMembershipRequestContext(request, tenantId)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })

    const { data: person, error: personError } = await supabaseAdmin.from('people').select('email').eq('id', result.context.personId).eq('tenant_id', tenantId).maybeSingle()
    if (personError) throw personError

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { cookies: { getAll: () => requestCookies(request), setAll: () => {} } },
    )
    const { data: authData } = await supabase.auth.getUser()
    const hasMatchingPersonalSession = Boolean(authData.user && await loginMatchesMembership(authData.user.id, result.context.membershipId, tenantId))

    return NextResponse.json({
      isOwner: result.context.roleKey === 'owner',
      roleKey: result.context.roleKey,
      canManageAccounts: result.context.roleKey === 'owner' || result.context.roleKey === 'admin',
      canManageRoles: result.context.roleKey === 'owner' || result.context.roleKey === 'admin',
      canManageIntegrations: result.context.roleKey === 'owner' || result.context.permissions.has(PERMISSIONS.communicationsConfigure),
      canManageBrand: result.context.roleKey === 'owner' || result.context.permissions.has(PERMISSIONS.tenantSettingsManage),
      canAccessDesignSystem: result.context.roleKey === 'owner' || result.context.roleKey === 'admin',
      canReadReporting: result.context.roleKey === 'owner' || (result.context.permissions.has(PERMISSIONS.billingRead) && result.context.permissions.has(PERMISSIONS.contactsRead)),
      canUpdateCredentials: hasMatchingPersonalSession,
      email: hasMatchingPersonalSession ? authData.user?.email || person?.email || null : person?.email || null,
      membershipId: result.context.membershipId,
      personId: result.context.personId,
      tenantId,
    })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}
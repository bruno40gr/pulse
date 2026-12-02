import { requireAccountAdministrator } from '@/lib/request-context'
import { authorizeTenantRequest } from '@/lib/tenant-request'

export type ImportAdminAccess =
  | { ok: true; tenantId: string; membershipId: string }
  | { ok: false; status: number; error: string }

/** A signed-in Owner/Admin, not merely someone who can read contacts. */
export async function requireImportAdministrator(request: Request): Promise<ImportAdminAccess> {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return access
  const administrator = await requireAccountAdministrator(request, access.tenantId)
  if (!administrator.ok) return administrator
  return { ok: true, tenantId: access.tenantId, membershipId: administrator.context.membershipId }
}

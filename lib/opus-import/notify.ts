import { supabaseAdmin } from '@/lib/supabase/admin'

/** Owner and Admin memberships, the only people the import job may report to. */
export async function importAdministratorMemberships(tenantId: string): Promise<string[]> {
  const { data: roles, error } = await supabaseAdmin
    .from('roles')
    .select('id')
    .eq('tenant_id', tenantId)
    .in('key', ['owner', 'admin'])
  if (error) throw error
  const roleIds = (roles || []).map(role => role.id as string)
  if (!roleIds.length) return []
  const { data: memberships, error: membershipError } = await supabaseAdmin
    .from('tenant_memberships')
    .select('id')
    .eq('tenant_id', tenantId)
    .in('role_id', roleIds)
    .in('status', ['active', 'unclaimed', 'invited'])
  if (membershipError) throw membershipError
  return (memberships || []).map(membership => membership.id as string)
}

/** One passive notice per event; nothing here asks the owner to approve anything. */
export async function notifyImportAdministrators(input: {
  tenantId: string
  reason: 'import.applied' | 'import.held' | 'import.missed_run'
  entityType: string
  entityId: string
  title: string
  body: string
  deduplicationKey: string
}): Promise<number> {
  const recipients = await importAdministratorMemberships(input.tenantId)
  if (!recipients.length) return 0
  const { error } = await supabaseAdmin.from('notifications').upsert(recipients.map(membershipId => ({
    tenant_id: input.tenantId,
    recipient_membership_id: membershipId,
    actor_membership_id: null,
    reason: input.reason,
    entity_type: input.entityType,
    entity_id: input.entityId,
    title: input.title,
    body: input.body,
    link: '/dashboard/imports',
    deduplication_key: input.deduplicationKey,
  })), { onConflict: 'tenant_id,recipient_membership_id,deduplication_key', ignoreDuplicates: true })
  if (error) throw error
  return recipients.length
}

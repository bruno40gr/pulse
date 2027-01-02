import { createServerClient } from '@supabase/ssr'
import { getAccessScope, getRequestActor, type PulseActor } from '@/lib/access'
import type { PermissionKey } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { findLinkedLoginMembership, findLoginMembership } from '@/lib/membership-logins'

export type AuthenticationSource = 'supabase' | 'legacy'

export type MembershipRequestContext = {
  authSource: AuthenticationSource
  authUserId: string | null
  membershipId: string
  tenantId: string
  personId: string
  roleId: string
  roleKey: string
  membershipStatus: 'unclaimed' | 'invited' | 'active' | 'suspended' | 'deactivated'
  permissions: ReadonlySet<string>
  legacyActor: PulseActor | null
}

export type RequestContextResult =
  | { ok: true; context: MembershipRequestContext }
  | { ok: false; status: number; error: string }

// Diagnostics are attached to this Request only, never an identity/session cache.
const accessTimings = new WeakMap<Request, Record<string, number>>()

export function getRequestAccessTimings(request: Request): Readonly<Record<string, number>> {
  return { ...accessTimings.get(request) }
}

async function measureAccess<T>(request: Request | undefined, stage: string, work: () => PromiseLike<T>): Promise<T> {
  const startedAt = Date.now()
  try {
    return await work()
  } finally {
    if (request) {
      let timings = accessTimings.get(request)
      if (!timings) { timings = {}; accessTimings.set(request, timings) }
      timings[stage] = (timings[stage] || 0) + Date.now() - startedAt
    }
  }
}

function requestCookies(request: Request) {
  const cookieHeader = request.headers.get('cookie') || ''
  return cookieHeader
    .split(';')
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const separatorIndex = part.indexOf('=')
      if (separatorIndex < 0) return { name: part, value: '' }
      return {
        name: part.slice(0, separatorIndex),
        value: decodeURIComponent(part.slice(separatorIndex + 1)),
      }
    })
}

export async function getSupabaseAuthUserId(request: Request) {
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => requestCookies(request), setAll: () => {} } },
  )
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) return null
  return data.user.id
}

async function loadMembershipContext(input: {
  tenantId: string
  authSource: AuthenticationSource
  authUserId: string | null
  legacyActor: PulseActor | null
  selectedMembership?: Awaited<ReturnType<typeof findLoginMembership>>
  request?: Request
}): Promise<RequestContextResult> {
  const membershipQuery = supabaseAdmin
    .from('tenant_memberships')
    .select('id, tenant_id, person_id, auth_user_id, role_id, status, legacy_access_enabled')
    .eq('tenant_id', input.tenantId)

  const { data: membership, error: membershipError } = input.selectedMembership
    ? { data: input.selectedMembership, error: null }
    : input.authUserId
      ? { data: await measureAccess(input.request, 'access_membership', () => findLoginMembership(input.authUserId!, input.tenantId)), error: null }
      : await measureAccess(input.request, 'access_membership', () => membershipQuery.eq('person_id', input.legacyActor!.personId).maybeSingle())
  if (membershipError) throw membershipError
  if (!membership) return { ok: false, status: 403, error: 'A staff membership is required for this account.' }
  const allowedStatuses = input.authSource === 'supabase' ? ['active'] : ['unclaimed', 'invited', 'active']
  if (!allowedStatuses.includes(membership.status)) {
    return { ok: false, status: 403, error: 'This staff account is not active.' }
  }
  if (input.authSource === 'legacy' && !membership.legacy_access_enabled) {
    return { ok: false, status: 403, error: 'Legacy access is disabled for this staff account.' }
  }

  // The FK-backed nested select resolves the role and its permission keys in one
  // database round trip. A join/query failure must deny access, never skip checks.
  const { data: role, error: roleError } = await measureAccess(input.request, 'access_role', () => supabaseAdmin
    .from('roles')
    .select('id, key, role_permissions(permission_id, permissions(key))')
    .eq('id', membership.role_id)
    .eq('tenant_id', input.tenantId)
    .maybeSingle())
  if (roleError) throw roleError
  if (!role) return { ok: false, status: 403, error: 'This staff account does not have a valid role.' }

  const mappings = role.role_permissions as unknown as { permissions: { key: string } | { key: string }[] | null }[]
  if (!Array.isArray(mappings)) throw new Error('Role permissions could not be verified.')
  const permissionKeys = mappings.flatMap(mapping => {
    const permissions = Array.isArray(mapping.permissions) ? mapping.permissions : [mapping.permissions]
    if (!permissions.length || permissions.some(permission => !permission || typeof permission.key !== 'string')) {
      throw new Error('Role permission could not be verified.')
    }
    return permissions.map(permission => permission!.key)
  })

  return {
    ok: true,
    context: {
      authSource: input.authSource,
      authUserId: input.authUserId,
      membershipId: membership.id,
      tenantId: membership.tenant_id,
      personId: membership.person_id,
      roleId: role.id,
      roleKey: role.key,
      membershipStatus: membership.status,
      permissions: new Set(permissionKeys),
      legacyActor: input.legacyActor,
    },
  }
}

/** Resolve an explicit selection or the identity's sole membership; never a school default. */
const requestContexts = new WeakMap<Request, Map<string | undefined, Promise<RequestContextResult>>>()

/** Request-local only: never reuse authorization across users or requests. */
export function resolveMembershipRequestContext(request: Request, tenantId?: string): Promise<RequestContextResult> {
  let contexts = requestContexts.get(request)
  if (!contexts) { contexts = new Map(); requestContexts.set(request, contexts) }
  const existing = contexts.get(tenantId)
  if (existing) return existing
  const result = resolveMembershipRequestContextUncached(request, tenantId)
  contexts.set(tenantId, result)
  return result
}

async function resolveMembershipRequestContextUncached(
  request: Request,
  tenantId?: string,
): Promise<RequestContextResult> {
  const legacyActor = await measureAccess(request, 'access_session', () => getRequestActor(request))
  if (legacyActor && getAccessScope(legacyActor).kind === 'demo') {
    return { ok: false, status: 403, error: 'Staff account access is required.' }
  }

  async function resolveIdentity(input: {
    authSource: AuthenticationSource
    authUserId: string | null
    legacyActor: PulseActor | null
  }): Promise<RequestContextResult> {
    let selectedTenant = tenantId
    let selectedMembership: Awaited<ReturnType<typeof findLoginMembership>> | undefined
    if (!selectedTenant) {
      let query = supabaseAdmin.from('tenant_memberships').select('id, tenant_id, person_id, auth_user_id, role_id, status, legacy_access_enabled')
      query = input.authUserId
        ? query.eq('auth_user_id', input.authUserId)
        : query.eq('person_id', input.legacyActor!.personId)
          .eq('legacy_access_enabled', true).in('status', ['unclaimed', 'invited', 'active'])
      // Inspect all primary memberships once so inactive primary accounts cannot
      // fall through to a linked login. Legacy selection still needs only two.
      const { data: primaryRows, error } = await measureAccess(request, 'access_selection', () => input.authUserId ? query : query.limit(2))
      if (error) throw error
      const data = input.authUserId ? primaryRows?.filter(row => row.status === 'active') : primaryRows
      if (input.authUserId && primaryRows?.length && !data?.length) {
        return { ok: false, status: 403, error: 'An active staff membership is required.' }
      }
      if (!data?.length && input.authUserId) {
        const membership = await measureAccess(request, 'access_linked_login', () => findLinkedLoginMembership(input.authUserId!))
        if (!membership || membership.status !== 'active') return { ok: false, status: 403, error: 'An active staff membership is required.' }
        selectedTenant = membership.tenant_id
        selectedMembership = membership
      } else {
        if (!data?.length) return { ok: false, status: 403, error: 'An active staff membership is required.' }
        if (data.length !== 1) return { ok: false, status: 400, error: 'Select an account before continuing.' }
        selectedTenant = data[0].tenant_id
        selectedMembership = data[0]
      }
    }
    return loadMembershipContext({ tenantId: selectedTenant!, ...input, selectedMembership, request })
  }

  const legacyResult = legacyActor
    ? await resolveIdentity({ authSource: 'legacy', authUserId: null, legacyActor })
    : null
  if (legacyResult?.ok) return legacyResult

  const authUserId = await measureAccess(request, 'access_auth_user', () => getSupabaseAuthUserId(request))
  if (!authUserId) return legacyResult || { ok: false, status: 401, error: 'Sign in is required.' }
  return resolveIdentity({ authSource: 'supabase', authUserId, legacyActor: null })
}

export async function resolveLegacyActorContext(
  actor: PulseActor | null,
  tenantId: string,
): Promise<RequestContextResult> {
  if (!actor) return { ok: false, status: 401, error: 'Sign in is required.' }
  if (getAccessScope(actor).kind === 'demo') {
    return { ok: false, status: 403, error: 'Staff account access is required.' }
  }

  return loadMembershipContext({
    tenantId,
    authSource: 'legacy',
    authUserId: null,
    legacyActor: actor,
  })
}

export async function requirePermission(
  request: Request,
  tenantId: string,
  permissionKey: PermissionKey,
): Promise<RequestContextResult> {
  const result = await resolveMembershipRequestContext(request, tenantId)
  if (!result.ok) return result
  if (result.context.roleKey === 'owner' || result.context.permissions.has(permissionKey)) return result
  return { ok: false, status: 403, error: 'You do not have permission to perform this action.' }
}

export async function requirePermissionActor(
  actor: PulseActor | null,
  tenantId: string,
  permissionKey: PermissionKey,
): Promise<RequestContextResult> {
  const result = await resolveLegacyActorContext(actor, tenantId)
  if (!result.ok) return result
  if (result.context.roleKey === 'owner' || result.context.permissions.has(permissionKey)) return result
  return { ok: false, status: 403, error: 'You do not have permission to perform this action.' }
}

export async function requireOwner(
  request: Request,
  tenantId: string,
): Promise<RequestContextResult> {
  const result = await resolveMembershipRequestContext(request, tenantId)
  if (!result.ok) return result
  if (result.context.roleKey === 'owner') return result
  return { ok: false, status: 403, error: 'Owner access required.' }
}

export async function requireAccountAdministrator(
  request: Request,
  tenantId: string,
): Promise<RequestContextResult> {
  const result = await resolveMembershipRequestContext(request, tenantId)
  if (!result.ok) return result
  if (result.context.roleKey === 'owner' || result.context.roleKey === 'admin') return result
  return { ok: false, status: 403, error: 'Owner or Admin access required.' }
}

export async function requireOwnerActor(
  actor: PulseActor | null,
  tenantId: string,
): Promise<RequestContextResult> {
  const result = await resolveLegacyActorContext(actor, tenantId)
  if (!result.ok) return result
  if (result.context.roleKey === 'owner') return result
  return { ok: false, status: 403, error: 'Owner access required.' }
}
/** MCP-only bridge: caller has already verified an OAuth grant and resource audience.
 * Never derive this identity from a request body, header or legacy session. */
export async function resolveVerifiedMcpMembership(authUserId: string, tenantId: string): Promise<RequestContextResult> {
  return loadMembershipContext({ tenantId, authUserId, authSource: 'supabase', legacyActor: null })
}

/** Bind a private, newly constructed Request to a verified context for shared read handlers.
 * The WeakMap is process-private and keyed by object identity; HTTP callers cannot set it. */
export function bindMcpReadContext(request: Request, context: MembershipRequestContext) {
  if (request.method !== 'GET' || context.authSource !== 'supabase' || context.membershipStatus !== 'active' || !context.authUserId ||
    new URL(request.url).searchParams.get('tenant') !== context.tenantId) throw Error('Invalid MCP read context')
  requestContexts.set(request,new Map([[context.tenantId,Promise.resolve({ok:true,context})]]))
}

import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { UUID_PATTERN } from '@/lib/band-creation-draft'
import { validateContactProfile } from '@/lib/contact-profile'
import { readDisplayFamilyAccountLinks } from '@/lib/family-account-server'
import { familyMemberLinks } from '@/lib/family-member-links'
import { normaliseRelationship } from '@/lib/family-relationships'

const headers = { 'Cache-Control': 'private, no-store' }
const roles = /^(family|student|parent|customer|guardian)$/

export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.contactsManage, allowDemo: false })
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status, headers })
  if (!access.context || roles.test(access.context.roleKey)) return Response.json({ error: 'Staff access is required.' }, { status: 403, headers })
  const requestedAccount = new URL(request.url).searchParams.get('account')
  const accountFilter = requestedAccount && UUID_PATTERN.test(requestedAccount) ? requestedAccount : null
  const accounts = []
  for (let offset = 0; ; offset += 500) {
    const result = await supabaseAdmin.from('accounts').select('id,name,email,phone')
      .eq('tenant_id', access.tenantId).order('id').range(offset, offset + 499)
    if (result.error) return Response.json({ error: 'Family accounts could not be loaded.' }, { status: 503, headers })
    accounts.push(...(result.data || []))
    if ((result.data || []).length < 500) break
  }
  const managers = []
  for (let offset = 0; ; offset += 500) {
    const result = await supabaseAdmin.from('account_holders').select('id,account_id,person_id,relationship,is_primary')
      .eq('tenant_id', access.tenantId).order('id').range(offset, offset + 499)
    if (result.error) return Response.json({ error: 'Account holders could not be loaded.' }, { status: 503, headers })
    managers.push(...(result.data || []))
    if ((result.data || []).length < 500) break
  }
  // Holder names travel with the family payload so the card never needs the roster.
  const holderNames = new Map<string, string>()
  const holderIds = [...new Set(managers.map(row => row.person_id).filter((id): id is string => Boolean(id)))]
  for (let offset = 0; offset < holderIds.length; offset += 500) {
    const result = await supabaseAdmin.from('people').select('id,first_name,last_name')
      .eq('tenant_id', access.tenantId).in('id', holderIds.slice(offset, offset + 500))
    if (result.error) return Response.json({ error: 'Account holders could not be loaded.' }, { status: 503, headers })
    for (const person of result.data || []) holderNames.set(person.id, `${person.first_name || ''} ${person.last_name || ''}`.trim())
  }
  const namedManagers = managers.map(row => ({ ...row, name: holderNames.get(row.person_id) || '' }))
  try {
    const family = await readDisplayFamilyAccountLinks(access.tenantId)
    // One family's members only: the card must not read the whole contact roster.
    let members: Record<string, unknown>[] | undefined
    if (accountFilter) {
      const group = new Set<string>([accountFilter])
      for (const link of family.links) {
        if (link.family_account_id === accountFilter) group.add(link.member_account_id)
        if (link.member_account_id === accountFilter) group.add(link.family_account_id)
      }
      const result = await supabaseAdmin.from('people')
        .select('id,first_name,last_name,email,phone,date_of_birth,custom_fields,students!inner(id,account_id,family_revision)')
        .eq('tenant_id', access.tenantId).in('students.account_id', [...group])
      if (result.error) return Response.json({ error: 'Family members could not be loaded.' }, { status: 503, headers })
      // The saved relationship is what the row shows. A missing link table must not hide
      // the members, so this only fills in the relationship and never gates the response.
      const linkRows = await supabaseAdmin.from('student_accounts')
        .select('account_id,relationship,is_primary,students!inner(person_id)')
        .in('account_id', [...group])
      const linksByPerson = familyMemberLinks(linkRows.error ? [] : (linkRows.data || []) as Parameters<typeof familyMemberLinks>[0])
      const rows = (result.data || []) as Array<Record<string, unknown> & { custom_fields?: Record<string, unknown> | null; students?: unknown }>
      members = rows
        .filter(person => person.custom_fields?.verification_fixture !== 'account-claim')
        .map(person => {
          const students = Array.isArray(person.students) ? person.students : person.students ? [person.students] : []
          const student = students[0] as { account_id?: string | null; family_revision?: number } | undefined
          return { id: person.id, first_name: person.first_name, last_name: person.last_name, email: person.email,
            phone: person.phone, date_of_birth: person.date_of_birth, custom_fields: person.custom_fields || {},
            is_student: true, account_id: student?.account_id || null, family_revision: student?.family_revision ?? 0,
            family_links: linksByPerson.get(String(person.id)) || [], linked_account_ids: [] }
        })
    }
    const actor = access.context
    let portalAccess: unknown
    if (accountFilter && process.env.ENABLE_PARENT_PORTAL === 'true' && process.env.ENABLE_PARENT_ACCESS === 'true'
        && actor.authSource === 'supabase' && actor.authUserId && actor.membershipStatus === 'active'
        && ['owner', 'admin'].includes(actor.roleKey)) {
      // A pending portal installation must never prevent ordinary family management.
      try {
        const result = await supabaseAdmin.rpc('parent_portal_access_status', {
          p_tenant: access.tenantId, p_member: actor.membershipId, p_login: actor.authUserId, p_account: accountFilter,
        })
        portalAccess = result.error || !Array.isArray(result.data) ? null : result.data
      } catch { portalAccess = null }
    }
    return Response.json({ portalAccess, accounts, managers: namedManagers, ...(members ? { members } : {}), family_account_links: family.links, account_linking_supported: family.supported }, { headers })
  } catch {
    return Response.json({ error: 'Family account links could not be loaded.' }, { status: 503, headers })
  }
}

export async function POST(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.contactsManage, allowDemo: false })
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status, headers })
  if (!access.context || roles.test(access.context.roleKey)) return Response.json({ error: 'Staff access is required.' }, { status: 403, headers })
  const raw = await request.text()
  if (raw.length > 12000) return Response.json({ error: 'Family request is too large.' }, { status: 413, headers })
  let body
  try { body = JSON.parse(raw) } catch { return Response.json({ error: 'Invalid family change.' }, { status: 400, headers }) }
  if (body?.kind === 'family-account-link') {
    if (!UUID_PATTERN.test(body.operationId || '') || !UUID_PATTERN.test(body.accountId || '')
      || !UUID_PATTERN.test(body.memberAccountId || '') || body.accountId === body.memberAccountId) {
      return Response.json({ error: 'Choose two different valid accounts.' }, { status: 400, headers })
    }
    const result = await supabaseAdmin.rpc('link_family_account', { p_tenant: access.tenantId, p_actor: access.context.membershipId,
      p_operation: body.operationId, p_change: { account_id: body.accountId, member_account_id: body.memberAccountId } })
    if (result.error) return Response.json({ error: 'Family account was not linked. Verify family-account storage is installed, then refresh and review existing links. Billing and messaging accounts have not been reassigned.' }, { status: 409, headers })
    return Response.json(result.data, { headers })
  }
  if (body && body.kind === 'manager-primary') {
    if (!UUID_PATTERN.test(body.operationId || '') || !UUID_PATTERN.test(body.accountId || '')
      || !UUID_PATTERN.test(body.personId || '')) {
      return Response.json({ error: 'Choose a valid account and person.' }, { status: 400, headers })
    }
    const result = await supabaseAdmin.rpc('set_primary_account_holder', { p_tenant: access.tenantId, p_actor: access.context.membershipId,
      p_operation: body.operationId, p_account: body.accountId, p_person: body.personId })
    if (result.error) {
      // The function refuses a minor, a person who is not a holder, and a stale operation.
      const refusal = result.error.message || ''
      return Response.json({ error: refusal.includes('Only an adult')
        ? 'Only an adult can be the primary account holder.'
        : refusal.includes('Not an account holder')
          ? 'That person is not an account holder on this account.'
          : 'The primary account holder was not changed. Refresh and try again.' }, { status: 409, headers })
    }
    return Response.json(result.data, { headers })
  }
  if (body && ['manager-link', 'manager-create', 'manager-unlink'].includes(body.kind)) {
    if (!UUID_PATTERN.test(body.operationId || '') || !UUID_PATTERN.test(body.accountId || '')
      || (body.kind !== 'manager-create' && !UUID_PATTERN.test(body.personId || ''))) {
      return Response.json({ error: 'Choose a valid account and person.' }, { status: 400, headers })
    }
    let fields = {}
    if (body.kind === 'manager-create') {
      const parsed = validateContactProfile({ first_name: body.firstName, last_name: body.lastName,
        email: body.email || null, phone: body.phone || null, date_of_birth: body.birthday || null })
      if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400, headers })
      fields = parsed.fields
    }
    // "Add account holder" must not manufacture a second person for someone already on
    // file. Exact email first, then exact case-insensitive name; two matches is a human
    // decision, so it stays a create and surfaces as a duplicate for review.
    let existingPersonId: string | null = null
    if (body.kind === 'manager-create') {
      const email = typeof (fields as { email?: string | null }).email === 'string' ? (fields as { email?: string }).email!.trim() : ''
      const firstName = String(body.firstName || '').trim()
      const lastName = String(body.lastName || '').trim()
      const lookup = email
        ? await supabaseAdmin.from('people').select('id,first_name,last_name,email').eq('tenant_id', access.tenantId).ilike('email', email).limit(2)
        : await supabaseAdmin.from('people').select('id,first_name,last_name,email').eq('tenant_id', access.tenantId)
          .ilike('first_name', firstName).ilike('last_name', lastName).limit(2)
      if (lookup.error) return Response.json({ error: 'Account holder was not saved. Refresh and try again.' }, { status: 503, headers })
      // Trust the row, not the filter: a wildcard or a loose driver must not attach
      // someone who does not actually match.
      const candidates = ((lookup.data || []) as Array<{ id: string; first_name?: string | null; last_name?: string | null; email?: string | null }>)
        .filter(row => email
          ? String(row.email || '').trim().toLowerCase() === email.toLowerCase()
          : String(row.first_name || '').trim().toLowerCase() === firstName.toLowerCase()
            && String(row.last_name || '').trim().toLowerCase() === lastName.toLowerCase())
      if (candidates.length === 1) existingPersonId = String(candidates[0].id)
    }
    const kind = existingPersonId ? 'manager-link' : body.kind
    const result = await supabaseAdmin.rpc('change_account_manager', { p_tenant: access.tenantId, p_actor: access.context.membershipId,
      p_operation: body.operationId, p_change: { kind, account_id: body.accountId, person_id: existingPersonId ?? (body.kind === 'manager-create' ? null : body.personId), fields } })
    if (result.error) return Response.json({ error: 'Account holder was not saved. Refresh and try again. The primary holder cannot be removed here.' }, { status: 409, headers })
    return Response.json(result.data, { headers })
  }
  // One list, normalised at the gate: an older surface may still say "Parent / guardian",
  // and it lands on the one word rather than being rejected or kept as a variant.
  const relationship = normaliseRelationship(typeof body?.relationship === 'string' ? body.relationship : null)
  if (!body || !UUID_PATTERN.test(body.operationId || '') || !UUID_PATTERN.test(body.accountId || '')
    || !['child', 'link-child', 'link-account', 'create-manager', 'unlink-child', 'dependent-relationship'].includes(body.kind)
    || (['link-child', 'link-account', 'create-manager', 'unlink-child', 'dependent-relationship'].includes(body.kind) && !UUID_PATTERN.test(body.personId || ''))
    || (body.kind === 'link-account' && !UUID_PATTERN.test(body.managerAccountId || ''))
    || (body.kind !== 'child' && (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0))
    || !relationship) {
    return Response.json({ error: 'Choose valid accounts, people and relationship.' }, { status: 400, headers })
  }
  let fields = {}
  if (body.kind === 'child' || body.kind === 'create-manager') {
    if (typeof body.firstName !== 'string' || typeof body.lastName !== 'string' || !body.firstName.trim() || !body.lastName.trim()) return Response.json({ error: 'First and last name are required.' }, { status: 400, headers })
    const parsed = validateContactProfile({ first_name: body.firstName, last_name: body.lastName,
      email: body.email || null, phone: body.phone || null, date_of_birth: body.birthday || null })
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400, headers })
    fields = parsed.fields
  }
  const result = await supabaseAdmin.rpc('change_contact_family', { p_tenant: access.tenantId, p_actor: access.context.membershipId,
    p_operation: body.operationId, p_change: { kind: body.kind, account_id: body.accountId, person_id: body.personId || null,
      manager_account_id: body.managerAccountId || null, expected_revision: body.expectedRevision ?? null, relationship, fields } })
  if (result.error) return Response.json({ error: 'Family change was not saved. Check the family-management migration and refresh the selected relationships. Primary account links cannot be removed here.' }, { status: 409, headers })
  return Response.json(result.data, { headers })
}
import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { crmSupabaseAdmin } from '@/lib/supabase/crm-admin'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { writeAccountAuditEvent } from '@/lib/account-audit'

const headers = { 'Cache-Control': 'private, no-store' }
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

/**
 * Link a lead to the person it became.
 *
 * A lead that enrols stops being only a lead: this records the contact it turned
 * into, so the lead list shows an existing student instead of a permanent inquiry
 * and future leads for that person resolve to them. It never overwrites an
 * existing link and never creates a person.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Lead not found.' }, { status: 404, headers })
  const body = await request.json().catch(() => null)
  const personId = typeof body?.person_id === 'string' && UUID.test(body.person_id) ? body.person_id : ''
  if (!personId) return NextResponse.json({ error: 'Choose the contact this lead became.' }, { status: 400, headers })
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.leadsManage, allowDemo: false, body })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })

  const intake = await crmSupabaseAdmin.from('lead_intakes')
    .select('id,person_id').eq('tenant_id', access.tenantId).eq('id', id).maybeSingle()
  if (intake.error) return NextResponse.json({ error: 'That lead could not be read. Try again.' }, { status: 503, headers })
  if (!intake.data) return NextResponse.json({ error: 'Lead not found.' }, { status: 404, headers })
  if (intake.data.person_id && intake.data.person_id !== personId) {
    return NextResponse.json({ error: 'This lead is already linked to a different contact.' }, { status: 409, headers })
  }

  const person = await supabaseAdmin.from('people').select('id').eq('tenant_id', access.tenantId).eq('id', personId).maybeSingle()
  if (person.error) return NextResponse.json({ error: 'That contact could not be verified.' }, { status: 503, headers })
  if (!person.data) return NextResponse.json({ error: 'That contact is not in this account.' }, { status: 400, headers })

  if (!intake.data.person_id) {
    const saved = await crmSupabaseAdmin.from('lead_intakes')
      .update({ person_id: personId }).eq('tenant_id', access.tenantId).eq('id', id).is('person_id', null)
      .select('id').maybeSingle()
    if (saved.error) return NextResponse.json({ error: 'The lead could not be linked. Try again.' }, { status: 503, headers })
    if (!saved.data) return NextResponse.json({ error: 'This lead was linked elsewhere. Reload the lead.' }, { status: 409, headers })
    await writeAccountAuditEvent({ tenantId: access.tenantId, actorMembershipId: access.context?.membershipId ?? 'system',
      eventType: 'leads.person_linked', metadata: { intake_id: id, person_id: personId } }).catch(() => false)
  }
  return NextResponse.json({ linked: true, person_id: personId }, { headers })
}

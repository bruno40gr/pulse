import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { requireAccountAdministrator } from '@/lib/request-context'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { smsBroadcasts, type BroadcastMessageRow } from '@/lib/inbox-broadcasts'

/** Off unless explicitly enabled; the route is invisible rather than half-working. */
function smsBroadcastsEnabled() {
  return process.env.ENABLE_SMS_BROADCASTS === 'enabled'
}

type PersonRow = { id: string; first_name: string | null; last_name: string | null }

export async function GET(request: Request) {
  if (!smsBroadcastsEnabled()) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.communicationsRead, allowDemo: true })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })

  // Reading communications is not permission to see a broadcast: it reveals who was
  // messaged and who has not replied. Owner/Admin only until explicitly widened,
  // enforced here rather than by hiding the row.
  const administrator = await requireAccountAdministrator(request, access.tenantId)
  if (!administrator.ok) return NextResponse.json({ error: administrator.error }, { status: administrator.status })

  try {
    const { data, error } = await supabaseAdmin
      .from('messages')
      .select('id, body, direction, status, error_message, created_at, contact_id, to_phone, from_phone, campaign_id')
      .eq('tenant_id', access.tenantId)
      .order('created_at', { ascending: true })
    if (error) throw error

    const broadcasts = smsBroadcasts((data || []) as BroadcastMessageRow[])
    const contactIds = [...new Set(broadcasts.flatMap(broadcast => broadcast.recipients
      .map(recipient => recipient.contactId).filter((id): id is string => Boolean(id))))]

    const people: PersonRow[] = []
    for (let offset = 0; offset < contactIds.length; offset += 100) {
      const page = await supabaseAdmin.from('people')
        .select('id, first_name, last_name')
        .eq('tenant_id', access.tenantId)
        .in('id', contactIds.slice(offset, offset + 100))
      if (page.error) throw page.error
      people.push(...((page.data || []) as PersonRow[]))
    }
    const nameById = new Map(people.map(person => [person.id, `${person.first_name || ''} ${person.last_name || ''}`.trim()]))

    return NextResponse.json({
      broadcasts: broadcasts.map(broadcast => ({
        ...broadcast,
        recipients: broadcast.recipients.map(recipient => ({
          ...recipient,
          name: (recipient.contactId ? nameById.get(recipient.contactId) : '') || '',
        })),
      })),
    })
  } catch {
    // Message text and phone numbers never leave the server in an error body.
    return NextResponse.json({ error: 'Broadcasts could not be loaded.' }, { status: 503 })
  }
}

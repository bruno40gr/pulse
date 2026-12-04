import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store' }
const MAX_TERMS = 6

/**
 * Indexed contact search over our own columns. It returns thin rows only — no
 * enrollments, no note history — so the contacts list can search server-side once
 * it is paginated. Every term must match one of the searchable fields.
 */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.contactsRead, allowDemo: true })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })
  const params = new URL(request.url).searchParams
  const query = (params.get('q') || '').trim().slice(0, 120)
  const limit = Math.min(Math.max(Number(params.get('limit')) || 50, 1), 100)
  if (!query) return NextResponse.json({ contacts: [], truncated: false }, { headers })
  const terms = query.split(/\s+/).filter(Boolean).slice(0, MAX_TERMS)
  try {
    let builder = supabaseAdmin.from('people')
      .select('id,first_name,last_name,email,phone')
      .eq('tenant_id', access.tenantId)
    for (const term of terms) {
      // PostgREST reserves these characters inside or(); names never need them.
      const value = term.replace(/[%,()*"\\]/g, '')
      if (!value) continue
      builder = builder.or([`first_name.ilike.%${value}%`, `last_name.ilike.%${value}%`,
        `email.ilike.%${value}%`, `phone.ilike.%${value}%`].join(','))
    }
    const { data, error } = await builder.order('last_name', { ascending: true })
      .order('first_name', { ascending: true }).order('id', { ascending: true }).limit(limit + 1)
    if (error) throw error
    const rows = (data || []).slice(0, limit).map(row => ({
      id: row.id, first_name: row.first_name, last_name: row.last_name, email: row.email, phone: row.phone }))
    return NextResponse.json({ contacts: rows, truncated: (data || []).length > limit }, { headers })
  } catch {
    return NextResponse.json({ error: 'Search could not be completed.' }, { status: 503, headers })
  }
}

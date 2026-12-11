import { authorizeTenantRequest } from '@/lib/tenant-request'
import { NextResponse } from 'next/server'
import { writeAccountAuditEvent } from '@/lib/account-audit'
import { PERMISSIONS } from '@/lib/permissions'
import { requirePermission } from '@/lib/request-context'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { validSignatureLogoUrl } from '@/lib/email-signature-fields'

const fields = 'logo_url, logo_on_white_url, logo_on_dark_url, brand_voice, brand_markdown'
const reviewFields = `${fields}, brand_source, brand_writing_examples` as const

const DEFAULTS = { logo_url: null, logo_on_white_url: null, logo_on_dark_url: null, brand_voice: null, brand_markdown: null }

function isMissingTableError(error: unknown): boolean {
  const databaseError = error as { code?: string; message?: string } | null
  const code = databaseError?.code
  const msg = databaseError?.message || ''
  return (
    code === 'PGRST116' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42P01' ||
    /schema cache|does not exist|relation .* does not exist/i.test(msg)
  )
}

export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.tenantSettingsRead, allowDemo: true })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  const tenantId = access.tenantId
  const brandPortal = new URL(request.url).searchParams.get('view') === 'portal'
  try {

    const { data, error } = await supabaseAdmin
      .from('tenant_settings')
      .select(brandPortal ? reviewFields : fields)
      .eq('tenant_id', tenantId)
      .maybeSingle()

    if (error && (brandPortal || !isMissingTableError(error))) throw error
    return NextResponse.json(data || DEFAULTS)
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.tenantSettingsManage, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  const tenantId = access.tenantId
  const brandPortal = new URL(request.url).searchParams.get('view') === 'portal'
  try {
    const permission = await requirePermission(request, tenantId, PERMISSIONS.tenantSettingsManage)
    if (!permission.ok) return NextResponse.json({ error: permission.error }, { status: permission.status })

    if (brandPortal && request.headers.get('origin') !== new URL(request.url).origin) {
      return NextResponse.json({ error: 'Open Brand Settings on this site to make changes.' }, { status: 403 })
    }
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Expected a brand settings object.' }, { status: 400 })
    }
    const logo_url = typeof body?.logo_url === 'string' ? body.logo_url.trim() || null : null
    const logos: Record<string, string | null> = {}
    for (const key of ['logo_on_white_url', 'logo_on_dark_url']) {
      if (body[key] === undefined) continue
      if (typeof body[key] !== 'string' || body[key].length > 2048 || !validSignatureLogoUrl(body[key].trim())) return NextResponse.json({ error: 'Use a public HTTPS URL for each logo.' }, { status: 400 })
      logos[key] = body[key].trim() || null
    }
    const brand_voice = typeof body?.brand_voice === 'string' ? body.brand_voice.trim() || null : null
    const brand_markdown = typeof body?.brand_markdown === 'string' ? body.brand_markdown.trim() || null : null
    if ((logo_url?.length || 0) > 2048 || (brand_voice?.length || 0) > 10000 || (brand_markdown?.length || 0) > 50000) {
      return NextResponse.json({ error: 'One or more brand settings are too long.' }, { status: 400 })
    }

    const changes: Record<string, string | null> = { ...logos }
    if (!brandPortal || 'logo_url' in body || 'logo_on_white_url' in body) {
      changes.logo_url = logos.logo_on_white_url === undefined ? logo_url : logos.logo_on_white_url
    }
    if (!brandPortal || 'brand_voice' in body) changes.brand_voice = brand_voice
    if (!brandPortal || 'brand_markdown' in body) changes.brand_markdown = brand_markdown
    if (brandPortal) {
      for (const [key, limit] of [['brand_source', 2048], ['brand_writing_examples', 10000]] as const) {
        if (body[key] === undefined) continue
        if (typeof body[key] !== 'string' || body[key].length > limit) {
          return NextResponse.json({ error: 'One or more brand settings are too long.' }, { status: 400 })
        }
        changes[key] = body[key].trim()
      }
    }
    if (!Object.keys(changes).length) return NextResponse.json({ error: 'Choose a brand setting to save.' }, { status: 400 })

    const { data, error } = await supabaseAdmin
      .from('tenant_settings')
      .upsert({ tenant_id: tenantId, ...changes, updated_at: new Date().toISOString() }, { onConflict: 'tenant_id' })
      .select(fields)
      .single()

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({ error: 'Brand logo settings are unavailable until Migration 028 is applied.' }, { status: 503 })
      }
      throw error
    }

    const auditRecorded = await writeAccountAuditEvent({
      tenantId,
      actorMembershipId: permission.context.membershipId,
      eventType: 'tenant_settings.brand_updated',
      metadata: {
        changed_fields: Object.keys(changes),
      },
    })

    return NextResponse.json({ ...data, auditRecorded })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}

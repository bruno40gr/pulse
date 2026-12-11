import { bandWritesEnabled, bandWorkspaceEnabled } from '@/lib/band-feature'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store' }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const allowed = new Set(['draft', 'active', 'forming', 'external', 'archived'])

async function guard(request: Request) {
  if (!bandWorkspaceEnabled() || !bandWritesEnabled()) return { ok: false as const, response: Response.json({ error: 'Not found.' }, { status: 404, headers }) }
  let body: Record<string, unknown> | null = null
  try { const parsed = await request.json(); body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null } catch { body = null }
  if (!body) return { ok: false as const, response: Response.json({ error: 'Invalid request.' }, { status: 400, headers }) }
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.contactsManage, allowDemo: false, body })
  if (!access.ok) return { ok: false as const, response: Response.json({ error: access.error }, { status: access.status, headers }) }
  const band = typeof body.band === 'string' ? body.band.trim() : ''
  if (!band || band.length > 200) return { ok: false as const, response: Response.json({ error: 'Choose a band.' }, { status: 400, headers }) }
  return { ok: true as const, tenantId: access.tenantId, band, body }
}

const text = (value: unknown, limit: number) => {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed && trimmed.length <= limit ? trimmed : null
}

/** Edit band details; renaming also moves memberships and band enrollments. */
export async function PATCH(request: Request) {
  const guardResult = await guard(request)
  if (!guardResult.ok) return guardResult.response
  const { tenantId, band, body } = guardResult
  const requestedName = text(body.name, 200)
  const status = typeof body.status === 'string' ? body.status.trim() : null
  if (status && !allowed.has(status)) return Response.json({ error: 'Choose a valid status.' }, { status: 400, headers })
  try {
    let currentBand = band
    if (requestedName && requestedName.toLowerCase() !== band.toLowerCase()) {
      const renamed = await supabaseAdmin.rpc('rename_band', { p_tenant: tenantId, p_old: band, p_new: requestedName })
      if (renamed.error) {
        const message = String(renamed.error.message || '')
        return Response.json({ error: message.includes('already exists') ? 'A band with that name already exists.' : 'Could not rename that band.' }, { status: message.includes('already exists') ? 409 : 503, headers })
      }
      currentBand = requestedName
    }
    const patch: Record<string, unknown> = { tenant_id: tenantId, band_name: currentBand, updated_at: new Date().toISOString() }
    if (status) patch.status = status
    if ('schedule' in body) patch.schedule = text(body.schedule, 400)
    if ('image_url' in body) patch.image_url = text(body.image_url, 2000)
    if ('logo_url' in body) patch.logo_url = text(body.logo_url, 2000)

    // The band's teacher is an assignment on the band itself.
    let coachSaved = true
    if ('coach' in body) {
      const coach = typeof body.coach === 'string' ? body.coach.trim() : ''
      if (coach && !uuid.test(coach)) return Response.json({ error: 'Choose a valid teacher.' }, { status: 400, headers })
      if (coach) {
        const teacher = await supabaseAdmin.from('people').select('id').eq('tenant_id', tenantId).eq('id', coach)
        if (teacher.error || !Array.isArray(teacher.data) || teacher.data.length !== 1) return Response.json({ error: 'Choose a teacher in this account.' }, { status: 400, headers })
      }
      patch.coach_person_id = coach || null
    }

    let saved = await supabaseAdmin.from('band_profiles').upsert(patch, { onConflict: 'tenant_id,band_name' })
    if (saved.error && 'logo_url' in patch && /logo_url/i.test(String(saved.error.message || ''))) {
      // The logo column ships with its own migration; keep the rest saved meanwhile.
      const { logo_url: _ignoredLogo, ...withoutLogo } = patch
      saved = await supabaseAdmin.from('band_profiles').upsert(withoutLogo, { onConflict: 'tenant_id,band_name' })
      if (!saved.error) return Response.json({ band: currentBand, logoSaved: false }, { headers })
    }
    if (saved.error && 'coach_person_id' in patch && /coach_person_id/i.test(String(saved.error.message || ''))) {
      // The coach column is not deployed everywhere yet; keep the band itself saved.
      const { coach_person_id: _ignored, ...withoutCoach } = patch
      saved = await supabaseAdmin.from('band_profiles').upsert(withoutCoach, { onConflict: 'tenant_id,band_name' })
      coachSaved = false
    }
    if (saved.error) throw saved.error
    return Response.json({ band: currentBand, coachSaved }, { headers })
  } catch { return Response.json({ error: 'Could not save that band.' }, { status: 503, headers }) }
}

/** Deleting a band archives it; enrollment history is never destroyed. */
export async function DELETE(request: Request) {
  const guardResult = await guard(request)
  if (!guardResult.ok) return guardResult.response
  const { tenantId, band } = guardResult
  try {
    const result = await supabaseAdmin.from('band_profiles')
      .upsert({ tenant_id: tenantId, band_name: band, status: 'archived', updated_at: new Date().toISOString() }, { onConflict: 'tenant_id,band_name' })
    if (result.error) throw result.error
    return Response.json({ archived: true }, { headers })
  } catch { return Response.json({ error: 'Could not delete that band.' }, { status: 503, headers }) }
}

import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { writeAccountAuditEvent } from '@/lib/account-audit'
import { brandLogos } from '@/lib/brand-logos'
import { brandFormatsForContent, brandImageTypes, emptyBrandDesign, maxBrandImageBytes, parseBrandDesign, parseBrandReference } from '@/lib/brand-portal'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { uuidPattern } from '@/lib/website-content'
import { contentAccess, contentJson, limitedBody } from '@/lib/website-content-server'

const referenceFields = 'id, revision, title, formats, notes, retired, observations'
const portalError = 'The brand portal could not be loaded. Please try again.'
const staleError = 'Someone changed this item. Reload the page before trying again.'

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const kind = params.get('kind')
  const formats = kind === null ? null : brandFormatsForContent(kind)
  if (kind !== null && !formats) return contentJson({ error: 'Choose a web content type.' }, 400)
  const access = formats
    ? await contentAccess(request)
    : await authorizeTenantRequest(request, { permission: PERMISSIONS.tenantSettingsRead })
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  const id = params.get('id')

  try {
    if (id !== null) {
      const revision = params.get('revision')
      if (!uuidPattern.test(id) || (revision !== null && !uuidPattern.test(revision))) {
        return contentJson({ error: 'Design not found.' }, 404)
      }
      let image = supabaseAdmin.from('tenant_brand_references').select('content_type, image_base64')
        .eq('tenant_id', access.tenantId).eq('id', id)
      if (revision !== null) image = image.eq('revision', revision)
      if (formats) image = image.eq('retired', false).overlaps('formats', formats)
      const { data, error } = await image.maybeSingle()
      if (error) return contentJson({ error: 'The design image could not be loaded.' }, 503)
      if (!data) return contentJson({ error: 'Design not found.' }, 404)
      return new Response(new Uint8Array(Buffer.from(data.image_base64, 'base64')), {
        headers: { 'Content-Type': data.content_type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
      })
    }

    let references = supabaseAdmin.from('tenant_brand_references').select(referenceFields)
      .eq('tenant_id', access.tenantId).order('retired').order('updated_at', { ascending: false }).order('id')
    if (formats) references = references.eq('retired', false).overlaps('formats', formats).limit(5)
    const [design, artwork, settings] = await Promise.all([
      supabaseAdmin.from('tenant_brand_design').select('design, revision').eq('tenant_id', access.tenantId).maybeSingle(),
      references,
      formats ? supabaseAdmin.from('tenant_settings')
        .select('logo_on_white_url, logo_on_dark_url, brand_voice, brand_markdown, brand_source, brand_writing_examples').eq('tenant_id', access.tenantId).maybeSingle() : null,
    ])
    if (design.error || artwork.error || settings?.error) return contentJson({ error: portalError }, 503)
    const brand = settings?.data
    return contentJson({
      design: { ...emptyBrandDesign, ...design.data?.design },
      revision: design.data?.revision ?? null,
      references: artwork.data ?? [],
      ...(formats ? { voice: brand?.brand_voice ?? '', guidelines: brand?.brand_source ? '' : brand?.brand_markdown ?? '', writingExamples: brand?.brand_writing_examples ?? design.data?.design?.voiceExamples ?? '', logos: brandLogos(brand) } : {}),
    })
  } catch {
    return contentJson({ error: portalError }, 503)
  }
}

async function writeAccess(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return { ok: false as const, status: 403, error: 'Open Brand Settings on this site to make changes.' }
  }
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.tenantSettingsManage })
  if (!access.ok) return access
  return access.context
    ? { ...access, context: access.context }
    : { ok: false as const, status: 403, error: 'You do not have permission to change this brand.' }
}

export async function PUT(request: Request) {
  const access = await writeAccess(request)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  let input
  let design
  try {
    input = JSON.parse((await limitedBody(request, 160 * 1024)).toString())
    const revision = input?.revision
    if (revision !== null && (typeof revision !== 'string' || !uuidPattern.test(revision))) throw new Error('Invalid brand revision.')
    design = parseBrandDesign(input.design)
  } catch (error) {
    return contentJson({ error: error instanceof Error && !(error instanceof SyntaxError) ? error.message : 'Enter valid brand guidelines.' }, 400)
  }
  const revision = randomUUID()
  try {
    const table = supabaseAdmin.from('tenant_brand_design')
    const { data, error } = await (input.revision === null
      ? table.insert({ tenant_id: access.tenantId, design, revision })
      : table.update({ design, revision }).eq('tenant_id', access.tenantId).eq('revision', input.revision))
      .select('revision').maybeSingle()
    if (error?.code === '23505' || (!error && !data)) return contentJson({ error: staleError }, 409)
    if (error) return contentJson({ error: 'Brand guidelines could not be saved. Please try again.' }, 503)
    await writeAccountAuditEvent({
      tenantId: access.tenantId, actorMembershipId: access.context.membershipId, eventType: 'tenant_settings.brand_design_updated',
    })
    return contentJson({ design, revision })
  } catch {
    return contentJson({ error: 'Brand guidelines could not be saved. Please try again.' }, 503)
  }
}

export async function POST(request: Request) {
  const access = await writeAccess(request)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  const params = new URL(request.url).searchParams
  const id = params.get('id')
  const previousRevision = params.get('revision')
  if (id !== null && (!uuidPattern.test(id) || !previousRevision || !uuidPattern.test(previousRevision))) {
    return contentJson({ error: 'Invalid design selection.' }, 400)
  }

  let fields
  let image: { image_base64: string; content_type: string } | undefined
  const type = request.headers.get('content-type') || ''
  if (!type.startsWith('multipart/form-data;')) return contentJson({ error: 'Choose a design to save.' }, 400)
  let bytes
  try {
    bytes = await limitedBody(request, maxBrandImageBytes + 32 * 1024)
  } catch {
    return contentJson({ error: 'Choose a design image up to 4 MB.' }, 413)
  }
  try {
    const form = await new Response(new Uint8Array(bytes), { headers: { 'Content-Type': type } }).formData()
    const { observations, ...details } = parseBrandReference(form)
    fields = { ...details, ...(id === null || form.has('observations') || form.has('image') ? { observations } : {}) }
    const file = form.get('image')
    if (file !== null) {
      if (typeof file === 'string' || file.size > maxBrandImageBytes || !brandImageTypes.includes(file.type)) {
        return contentJson({ error: 'Choose a JPG, PNG, or WebP image up to 4 MB.' }, 400)
      }
      const original = Buffer.from(await file.arrayBuffer())
      const metadata = await sharp(original, { limitInputPixels: 25_000_000 }).metadata().catch(() => null)
      if (!metadata || file.type !== `image/${metadata.format}`) return contentJson({ error: 'Choose a valid JPG, PNG, or WebP image.' }, 400)
      image = { image_base64: original.toString('base64'), content_type: file.type }
    }
    if (id === null && !image) return contentJson({ error: 'Choose an image for this design.' }, 400)
  } catch (error) {
    return contentJson({ error: error instanceof Error && error.message ? error.message : 'We couldn’t read this design.' }, 400)
  }

  try {
    const change = { ...fields, ...image, updated_at: new Date().toISOString(), revision: randomUUID() }
    const table = supabaseAdmin.from('tenant_brand_references')
    const { data, error } = await (id === null
      ? table.insert({ ...change, tenant_id: access.tenantId })
      : table.update(change).eq('tenant_id', access.tenantId).eq('id', id).eq('revision', previousRevision))
      .select(referenceFields).maybeSingle()
    if (error) return contentJson({ error: 'The reference design could not be saved. Please try again.' }, 503)
    if (!data) return contentJson({ error: staleError }, 409)
    await writeAccountAuditEvent({
      tenantId: access.tenantId, actorMembershipId: access.context.membershipId,
      eventType: 'tenant_settings.brand_reference_updated', metadata: { id: data.id, retired: fields.retired },
    })
    return contentJson(data, id === null ? 201 : 200)
  } catch {
    return contentJson({ error: 'The reference design could not be saved. Please try again.' }, 503)
  }
}

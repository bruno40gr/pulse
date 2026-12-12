import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { writeAccountAuditEvent } from '@/lib/account-audit'
import { PERMISSIONS } from '@/lib/permissions'
import { photoInputLimit, renderStudentPhoto, studentPhotoResponse } from '@/lib/student-photo-server'
import { maxPhotoBytes, photoCropPath, photoTypes, photoUses, readPhotoCrop } from '@/lib/student-photos'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { uuidPattern } from '@/lib/website-content'
import { contentAccess, contentJson, limitedBody } from '@/lib/website-content-server'
import { studioApprovalNote, studioPhotoUses } from '@/lib/flyer-formats'

const photoFields = 'id, revision, title, tags, approved_uses, approval_note'
const availablePhotoFields = 'id, revision, title, tags, approved_uses:effective_uses'
const managerAccess = (request: Request) => authorizeTenantRequest(request, { permission: PERMISSIONS.tenantSettingsManage })

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const approvedOnly = params.get('approved') === 'true'
  const use = photoUses.find(option => option.value === (params.get('use') ?? 'website'))?.value
  if (approvedOnly && !use) return contentJson({ error: 'Choose Website or Print.' }, 400)
  const access = approvedOnly ? await contentAccess(request) : await managerAccess(request)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  const id = params.get('id')
  const view = params.get('view')
  if ((id !== null && !uuidPattern.test(id)) || (view !== null && (!id || !['image', 'usage'].includes(view)))) {
    return contentJson({ error: 'Photo not found.' }, 404)
  }
  if (view === 'usage' && approvedOnly) return contentJson({ error: 'Brand Settings access required.' }, 403)

  try {
    const table = supabaseAdmin.from('tenant_student_photos_eligible')
    if (view === 'usage') {
      const { data, error } = await supabaseAdmin.rpc('student_photo_usage', { p_tenant: access.tenantId, p_photo: id })
      if (error) return contentJson({ error: 'Photo usage could not be loaded.' }, 503)
      return contentJson({ items: data ?? [] })
    }
    if (view === 'image') {
      let query = table.select('image_base64').eq('tenant_id', access.tenantId).eq('id', id)
      if (approvedOnly) query = query.contains('effective_uses', [use])
      const { data, error } = await query.maybeSingle()
      if (error) return contentJson({ error: 'The photo could not be loaded.' }, 503)
      if (!data) return contentJson({ error: 'Photo not found.' }, 404)
      return studentPhotoResponse(await renderStudentPhoto(Buffer.from(data.image_base64, 'base64')))
    }
    let query = table.select(approvedOnly ? availablePhotoFields : `${photoFields}, effective_uses`)
      .eq('tenant_id', access.tenantId).order('updated_at', { ascending: false }).order('id')
    if (approvedOnly) query = query.contains('effective_uses', [use])
    const { data, error } = await query
    if (error) return contentJson({ error: 'The photo library could not be loaded.' }, 503)
    return contentJson({ photos: data ?? [] })
  } catch {
    return contentJson({ error: 'The photo library could not be loaded.' }, 503)
  }
}

export async function POST(request: Request) {
  const params = new URL(request.url).searchParams
  if (params.get('action') === 'crop') return createCrop(request, params.get('id'), params.get('use'))
  if (params.get('action') === 'studio') return studioUpload(request)

  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return contentJson({ error: 'Open the photo library on this site to make changes.' }, 403)
  }
  const access = await managerAccess(request)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  if (!access.context) return contentJson({ error: 'Brand Settings access required.' }, 403)
  const id = params.get('id')
  if (id !== null && !uuidPattern.test(id)) return contentJson({ error: 'Photo not found.' }, 404)

  let form: FormData
  try {
    const type = request.headers.get('content-type') || ''
    if (!type.startsWith('multipart/form-data;')) return contentJson({ error: 'Choose a photo to save.' }, 400)
    const bytes = await limitedBody(request, maxPhotoBytes + 32 * 1024)
    form = await new Response(new Uint8Array(bytes), { headers: { 'Content-Type': type } }).formData()
  } catch {
    return contentJson({ error: 'Choose a JPG, PNG, or WebP photo up to 4 MB.' }, 400)
  }
  const title = form.get('title')
  const tags = form.get('tags')
  const note = form.get('approval_note')
  const revision = form.get('revision')
  const selectedUses = form.getAll('approved_uses')
  if (typeof title !== 'string' || !title.trim() || title.length > 120 || typeof tags !== 'string' ||
    typeof note !== 'string' || note.length > 2000 || selectedUses.some(value => !photoUses.some(use => use.value === value))) {
    return contentJson({ error: 'Enter a photo name, tags, and valid approval details.' }, 400)
  }
  const normalizedTags = [...new Set(tags.split(',').map(tag => tag.trim().toLowerCase()).filter(Boolean))]
  if (normalizedTags.length > 12 || normalizedTags.some(tag => tag.length > 40)) {
    return contentJson({ error: 'Use up to 12 tags of 40 characters each.' }, 400)
  }
  const fields = {
    title: title.trim(), tags: normalizedTags, approval_note: note.trim(), approved_uses: [...new Set(selectedUses.map(String))],
    revision: randomUUID(), updated_at: new Date().toISOString(),
  }

  try {
    const table = supabaseAdmin.from('tenant_student_photos')
    let write
    if (id === null) {
      const file = form.get('image')
      if (!file || typeof file === 'string' || file.size > maxPhotoBytes || !photoTypes.includes(file.type)) {
        return contentJson({ error: 'Choose a JPG, PNG, or WebP photo up to 4 MB.' }, 400)
      }
      const original = Buffer.from(await file.arrayBuffer())
      const metadata = await sharp(original, { limitInputPixels: photoInputLimit }).metadata().catch(() => null)
      if (!metadata || file.type !== `image/${metadata.format}`) return contentJson({ error: 'Choose a valid JPG, PNG, or WebP photo.' }, 400)
      // Validate decoding before saving the original. Only metadata-free previews and crops are served.
      try { await renderStudentPhoto(original) } catch { return contentJson({ error: 'This photo could not be opened.' }, 400) }
      write = table.insert({ ...fields, tenant_id: access.tenantId, image_base64: original.toString('base64'), content_type: file.type })
    } else {
      if (typeof revision !== 'string' || !uuidPattern.test(revision) || form.has('image')) {
        return contentJson({ error: 'Reload this photo before making changes.' }, 400)
      }
      write = table.update(fields).eq('tenant_id', access.tenantId).eq('id', id).eq('revision', revision)
    }
    const { data, error } = await write.select(photoFields).maybeSingle()
    if (error) return contentJson({ error: 'The photo could not be saved.' }, 503)
    if (!data) return contentJson({ error: 'This photo changed. Reload the library before saving.' }, 409)
    await writeAccountAuditEvent({ tenantId: access.tenantId, actorMembershipId: access.context.membershipId,
      eventType: 'tenant_settings.student_photo_updated', metadata: { photo_id: data.id, approved_uses: fields.approved_uses } })
    return contentJson(data, id === null ? 201 : 200)
  } catch {
    return contentJson({ error: 'The photo could not be saved.' }, 503)
  }
}

/**
 * A photo chosen while designing is approved for every Studio placement at once, so the
 * owner is never asked to approve the same picture again later. It is authorised by the
 * same access that opens Studio, which keeps Brand Settings out of the design path, and it
 * only creates new records: a photo already in the library keeps the approvals it was given.
 */
async function studioUpload(request: Request) {
  const access = await contentAccess(request, true)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  if (!access.context) return contentJson({ error: 'Studio access required.' }, 403)
  let form: FormData
  try {
    const type = request.headers.get('content-type') || ''
    if (!type.startsWith('multipart/form-data;')) return contentJson({ error: 'Choose a photo to save.' }, 400)
    const bytes = await limitedBody(request, maxPhotoBytes + 32 * 1024)
    form = await new Response(new Uint8Array(bytes), { headers: { 'Content-Type': type } }).formData()
  } catch {
    return contentJson({ error: 'Choose a JPG, PNG, or WebP photo up to 4 MB.' }, 400)
  }
  // The approval is decided here, not by the caller, and a Studio upload never edits a record.
  if (form.has('id') || form.has('revision')) return contentJson({ error: 'Studio can only add a new photo.' }, 400)
  const title = form.get('title')
  const file = form.get('image')
  if (typeof title !== 'string' || !title.trim() || title.length > 120) return contentJson({ error: 'Give the photo a name up to 120 characters.' }, 400)
  if (!file || typeof file === 'string' || file.size > maxPhotoBytes || !photoTypes.includes(file.type)) {
    return contentJson({ error: 'Choose a JPG, PNG, or WebP photo up to 4 MB.' }, 400)
  }
  const original = Buffer.from(await file.arrayBuffer())
  const metadata = await sharp(original, { limitInputPixels: photoInputLimit }).metadata().catch(() => null)
  if (!metadata || file.type !== `image/${metadata.format}`) return contentJson({ error: 'Choose a valid JPG, PNG, or WebP photo.' }, 400)
  try { await renderStudentPhoto(original) } catch { return contentJson({ error: 'This photo could not be opened.' }, 400) }
  const { data, error } = await supabaseAdmin.from('tenant_student_photos').insert({
    tenant_id: access.tenantId, image_base64: original.toString('base64'), content_type: file.type,
    title: title.trim(), tags: [], approval_note: studioApprovalNote, approved_uses: studioPhotoUses,
    revision: randomUUID(), updated_at: new Date().toISOString(),
  }).select(photoFields).maybeSingle()
  if (error || !data) return contentJson({ error: 'The photo could not be saved.' }, 503)
  await writeAccountAuditEvent({ tenantId: access.tenantId, actorMembershipId: access.context.membershipId,
    eventType: 'tenant_settings.student_photo_updated', metadata: { photo_id: data.id, approved_uses: studioPhotoUses, source: 'studio' } })
  return contentJson(data, 201)
}

async function createCrop(request: Request, id: string | null, intendedUse: string | null) {
  const access = await contentAccess(request, true)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  const use = photoUses.find(option => option.value === intendedUse)?.value
  if (!use) return contentJson({ error: 'Choose Website or Print.' }, 400)
  if (!id || !uuidPattern.test(id)) return contentJson({ error: 'Photo not found.' }, 404)
  let crop
  try {
    const input = JSON.parse((await limitedBody(request, 2048)).toString())
    crop = input?.frame === 'original' ? undefined : readPhotoCrop(input)
  }
  catch { return contentJson({ error: 'Choose a crop size and position.' }, 400) }
  try {
    const { data: photo, error } = await supabaseAdmin.from('tenant_student_photos_eligible').select('image_base64')
      .eq('tenant_id', access.tenantId).eq('id', id).contains('effective_uses', [use]).maybeSingle()
    if (error) return contentJson({ error: 'The photo could not be loaded.' }, 503)
    if (!photo) return contentJson({ error: 'This photo is no longer available for use.' }, 409)
    const jpeg = await renderStudentPhoto(Buffer.from(photo.image_base64, 'base64'), crop, 1800)
    const { data, error: saveError } = await supabaseAdmin.rpc('store_student_photo_crop', {
      p_tenant: access.tenantId, p_photo: id, p_image: jpeg.toString('base64'), p_use: use,
    })
    if (saveError) return contentJson({ error: 'The crop could not be saved.' }, 503)
    if (typeof data !== 'string') return contentJson({ error: 'This photo is no longer available for use.' }, 409)
    return contentJson({ url: photoCropPath(access.tenantId, data) }, 201)
  } catch {
    return contentJson({ error: 'The crop could not be saved.' }, 503)
  }
}

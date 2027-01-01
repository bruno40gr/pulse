import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { assetPath, privateAssetFolder, uuidPattern } from '@/lib/website-content'
import { contentAccess, contentJson, limitedBody } from '@/lib/website-content-server'
import { photoUses } from '@/lib/student-photos'
import { readStudentPhotoCrop, studentPhotoResponse } from '@/lib/student-photo-server'
import { cloudinaryConfiguration, downloadContentImage, uploadContentImage } from '@/lib/cloudinary-content'

const referenceFolder = (tenant: string) => `${privateAssetFolder}/${tenant}/approved-designs/`
const referenceLayout = /^(full-photo|photo-panel|solid-type|graphic-vector|photo-collage)$/

export async function POST(request: Request) {
  const access = await contentAccess(request, true)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  const layout = request.headers.get('x-studio-reference')
  if (layout !== null && (!referenceLayout.test(layout) || request.headers.has('x-studio-photo-crop'))) {
    return contentJson({ error: 'Invalid design reference.' }, 400)
  }
  const sourceCrop = request.headers.get('x-studio-photo-crop')
  if (sourceCrop !== null && !uuidPattern.test(sourceCrop)) return contentJson({ error: 'Choose an approved photo.' }, 400)
  const intendedUse = request.headers.get('x-studio-photo-use') ?? 'website'
  const use = photoUses.find(option => option.value === intendedUse)?.value
  if (!use) return contentJson({ error: 'Choose a valid photo use.' }, 400)
  try { cloudinaryConfiguration() } catch { return contentJson({ error: 'Cloudinary uploads are not configured. Contact the administrator.' }, 503) }
  let bytes: Buffer
  try { bytes = await limitedBody(request, 4 * 1024 * 1024) }
  catch { return contentJson({ error: 'Choose an image smaller than 4 MB.' }, 413) }
  const mime = request.headers.get('content-type')
  const valid = mime === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    : mime === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : mime === 'image/webp' ? bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' : false
  if (!valid) return contentJson({ error: 'Choose a valid JPG, PNG, or WebP image.' }, 400)
  const id = randomUUID()
  try {
    if (sourceCrop && !await readStudentPhotoCrop(access.tenantId, sourceCrop, use)) {
      return contentJson({ error: 'The student photo is no longer approved for the selected use.' }, 409)
    }
    const asset = await uploadContentImage(bytes, mime ?? 'image/jpeg', layout ? `${referenceFolder(access.tenantId)}${layout}/${id}` : `odeon/website/${access.tenantId}/${id}`)
    const { error } = await supabaseAdmin.from('website_content_assets').insert({ id, tenant_id: access.tenantId, cloudinary_public_id: asset.publicId, cloudinary_asset_id: asset.assetId, format: asset.format, content_type: mime, created_by: access.context.membershipId,
      ...(sourceCrop ? { source_photo_crop_id: sourceCrop } : {}) })
    if (error) {
      // The provider may already have accepted this upload. Keep it private and
      // record its identifier for reconciliation rather than deleting uncertain assets.
      console.error('Unattached private Cloudinary upload:', asset.assetId)
      return contentJson({ error: 'The image could not be attached. Please retry; the unattached upload remains private.' }, 503)
    }
    return contentJson({ url: assetPath(access.tenantId, id) }, 201)
  } catch { return contentJson({ error: 'Cloudinary upload failed. Please retry or contact the administrator.' }, 503) }
}

export async function GET(request: Request) {
  const access = await contentAccess(request)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  const params = new URL(request.url).searchParams
  if (params.get('recent') === 'designs') {
    const folder = referenceFolder(access.tenantId)
    const { data, error } = await supabaseAdmin.from('website_content_assets')
      .select('id,created_at,cloudinary_public_id')
      .eq('tenant_id', access.tenantId).eq('created_by', access.context.membershipId)
      .like('cloudinary_public_id', folder + '%').order('created_at', { ascending: false }).limit(6)
    if (error) return contentJson({ error: 'Recent designs are unavailable.' }, 503)
    return contentJson({ designs: (data ?? []).map(row => ({
      id: row.id, createdAt: row.created_at, url: assetPath(access.tenantId, row.id),
      layout: row.cloudinary_public_id.slice(folder.length).split('/')[0],
    })) })
  }
  const crop = params.get('crop')
  if (crop !== null) {
    if (!uuidPattern.test(crop) || params.has('id')) return contentJson({ error: 'Image not found.' }, 404)
    try {
      const bytes = await readStudentPhotoCrop(access.tenantId, crop)
      return bytes ? studentPhotoResponse(bytes) : contentJson({ error: 'This photo is no longer available for use.' }, 404)
    } catch { return contentJson({ error: 'Image unavailable.' }, 503) }
  }
  const id = params.get('id') || ''
  if (!uuidPattern.test(id)) return contentJson({ error: 'Image not found.' }, 404)
  const { data, error } = await supabaseAdmin.from('website_content_assets').select('cloudinary_asset_id,cloudinary_public_id,created_by').eq('tenant_id', access.tenantId).eq('id', id).maybeSingle()
  if (error || !data || (data.cloudinary_public_id?.startsWith(referenceFolder(access.tenantId)) && data.created_by !== access.context.membershipId)) return contentJson({ error: 'Image not found.' }, 404)
  try {
    const file = await downloadContentImage(data.cloudinary_asset_id)
    return new Response(file.body, { headers: { 'Content-Type': file.headers.get('content-type') ?? 'application/octet-stream', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })
  } catch { return contentJson({ error: 'Image unavailable.' }, 503) }
}
export async function HEAD(request: Request) {
  const access = await contentAccess(request)
  if (!access.ok) return new Response(null, { status: access.status })
  const params = new URL(request.url).searchParams
  const crop = params.get('crop')
  const use = photoUses.find(option => option.value === params.get('use'))?.value
  if (!crop || !uuidPattern.test(crop) || !use) return new Response(null, { status: 404 })
  try {
    const bytes = await readStudentPhotoCrop(access.tenantId, crop, use)
    return new Response(null, { status: bytes ? 204 : 404, headers: { 'Cache-Control': 'private, no-store' } })
  } catch { return new Response(null, { status: 503 }) }
}

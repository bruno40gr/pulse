import { supabaseAdmin } from '@/lib/supabase/admin'
import { assetPath, isPrivateAsset, uuidPattern } from '@/lib/website-content'
import { contentJson } from '@/lib/website-content-server'
import { publicTenant, publishedContent } from '@/lib/website-content-public'
import { downloadContentImage } from '@/lib/cloudinary-content'
import { readStudentPhotoCrop, studentPhotoResponse } from '@/lib/student-photo-server'
import { photoCropPath, visiblePhotoPaths } from '@/lib/student-photos'
import type { StudioDraft } from '@/lib/content-studio'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const tenant = publicTenant()
  const params = new URL(request.url).searchParams
  const crop = params.get('crop')
  const id = crop ?? params.get('id') ?? ''
  if (!tenant || !uuidPattern.test(id) || (crop !== null && params.has('id'))) return contentJson({ error: 'Image not found.' }, 404)
  try {
    const records = await publishedContent(tenant)
    const path = crop === null ? assetPath(tenant, id) : photoCropPath(tenant, crop)
    // Only a picture a published item actually shows may leave the building. The logo-free
    // master and the raw provider output are never in that set, so no published record can
    // hand them out, and designs are not published content at all.
    if (!records.some(row => visiblePhotoPaths(row.published as StudioDraft).includes(path))) return contentJson({ error: 'Image not found.' }, 404)
    if (crop !== null) {
      const bytes = await readStudentPhotoCrop(tenant, crop, 'website')
      return bytes ? studentPhotoResponse(bytes) : contentJson({ error: 'Image not found.' }, 404)
    }
    const { data, error } = await supabaseAdmin.from('website_content_assets').select('cloudinary_asset_id, cloudinary_public_id, source_photo_crop_id').eq('tenant_id', tenant).eq('id', id).maybeSingle()
    if (error || !data) return contentJson({ error: 'Image not found.' }, 404)
    // A private working record never leaves the building, whatever a saved draft claims.
    if (isPrivateAsset(data.cloudinary_public_id)) return contentJson({ error: 'Image not found.' }, 404)
    if (data.source_photo_crop_id && !await readStudentPhotoCrop(tenant, data.source_photo_crop_id, 'website')) {
      return contentJson({ error: 'Image not found.' }, 404)
    }
    const file = await downloadContentImage(data.cloudinary_asset_id)
    return new Response(file.body, { headers: { 'Content-Type': file.headers.get('content-type')!, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
  } catch { return contentJson({ error: 'Image unavailable.' }, 503) }
}

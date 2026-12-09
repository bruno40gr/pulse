import sharp from 'sharp'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { cropRectangle, type PhotoCrop, type PhotoUse } from './student-photos'

export const photoInputLimit = 25_000_000

export async function renderStudentPhoto(bytes: Buffer, crop?: PhotoCrop, maxEdge?: number) {
  const image = sharp(bytes, { limitInputPixels: photoInputLimit }).autoOrient()
  if (crop) {
    const metadata = await image.metadata()
    const { width, height } = metadata.autoOrient
    image.extract(cropRectangle(width, height, crop))
  }
  const edge = maxEdge ?? (crop ? 1800 : 720)
  return image.resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' }).jpeg({ quality: 88 }).toBuffer()
}

export async function readStudentPhotoCrop(tenant: string, crop: string, use?: PhotoUse) {
  const { data, error } = await supabaseAdmin.rpc('read_student_photo_crop', {
    p_tenant: tenant, p_crop: crop, p_use: use ?? null,
  })
  if (error) throw new Error('The photo could not be loaded.')
  return typeof data === 'string' && data ? Buffer.from(data, 'base64') : null
}

export function studentPhotoResponse(bytes: Buffer) {
  return new Response(new Uint8Array(bytes), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}

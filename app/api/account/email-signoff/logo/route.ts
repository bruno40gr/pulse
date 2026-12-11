import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { limitedBody } from '@/lib/website-content-server'
import { supabaseAdmin } from '@/lib/supabase/admin'

const bucket = 'email-signature-logos'
const maxSize = 2 * 1024 * 1024
const headers = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  const brand = new URL(request.url).searchParams.get('scope') === 'brand'
  if (brand && request.headers.get('origin') !== new URL(request.url).origin) {
    return NextResponse.json({ error: 'Open Brand Settings on this site to upload a logo.' }, { status: 403, headers })
  }
  const access = await authorizeTenantRequest(request, { allowDemo: false, ...(brand ? { permission: PERMISSIONS.tenantSettingsManage } : {}) })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })
  if (!access.context) return NextResponse.json({ error: 'Sign in to upload a logo.' }, { status: 403, headers })
  if (Number(request.headers.get('content-length')) > maxSize + 65536) return NextResponse.json({ error: 'Choose an image smaller than 2 MB.' }, { status: 413, headers })
  try {
    const contentType = request.headers.get('content-type')
    if (!contentType?.startsWith('multipart/form-data;')) return NextResponse.json({ error: 'Choose a logo image.' }, { status: 400, headers })
    const body = await limitedBody(request, maxSize + 65536)
    const form = await new Response(new Uint8Array(body), { headers: { 'content-type': contentType } }).formData()
    const file = form.get('file')
    if (!(file instanceof File) || !file.size || file.size > maxSize) return NextResponse.json({ error: 'Choose a PNG, JPEG or WebP image smaller than 2 MB.' }, { status: 400, headers })
    const original = Buffer.from(await file.arrayBuffer())
    const type = original.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png'
      : original[0] === 255 && original[1] === 216 && original[2] === 255 ? 'image/jpeg'
      : original.toString('ascii', 0, 4) === 'RIFF' && original.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : ''
    if (!type || type !== file.type) return NextResponse.json({ error: 'Choose a valid PNG, JPEG or WebP image.' }, { status: 400, headers })
    const bytes = brand ? await sharp(original, { limitInputPixels: 25_000_000 }).rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).toBuffer().catch(() => null) : original
    if (!bytes || bytes.length > maxSize) return NextResponse.json({ error: 'Choose a valid logo image smaller than 2 MB.' }, { status: 400, headers })
    const existing = await supabaseAdmin.storage.getBucket(bucket)
    if (existing.error) {
      if (String(existing.error.statusCode) !== '404') throw existing.error
      const created = await supabaseAdmin.storage.createBucket(bucket, { public: true, fileSizeLimit: maxSize, allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'] })
      if (created.error && String(created.error.statusCode) !== '409') throw created.error
    } else if (!existing.data.public) throw new Error('Logo bucket must be public')
    const extension = type === 'image/jpeg' ? 'jpg' : type.split('/')[1]
    const path = `${access.tenantId}/${brand ? 'brand' : access.context.membershipId}/${createHash('sha256').update(bytes).digest('hex')}.${extension}`
    const uploaded = await supabaseAdmin.storage.from(bucket).upload(path, bytes, { contentType: type, upsert: true, cacheControl: '31536000' })
    if (uploaded.error) throw uploaded.error
    const { data } = supabaseAdmin.storage.from(bucket).getPublicUrl(path)
    return NextResponse.json({ url: data.publicUrl }, { headers })
  } catch {
    return NextResponse.json({ error: 'Logo upload failed. Try again or paste a public HTTPS image URL.' }, { status: 503, headers })
  }
}
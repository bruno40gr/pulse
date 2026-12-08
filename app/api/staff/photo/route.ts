import { randomUUID } from 'node:crypto'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { NextResponse } from 'next/server'
import { limitedBody } from '@/lib/website-content-server'
import { cloudinaryConfiguration, uploadPublicImage } from '@/lib/cloudinary-content'

/** Bytes only. The browser cannot ask the provider directly, and the school never gets a key. */
export async function POST(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffManage, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  try { cloudinaryConfiguration() } catch { return NextResponse.json({ error: 'Photo uploads are not configured. Contact the administrator.' }, { status: 503 }) }

  let bytes: Buffer
  try { bytes = await limitedBody(request, 4 * 1024 * 1024) }
  catch { return NextResponse.json({ error: 'Choose a photo smaller than 4 MB.' }, { status: 413 }) }

  const mime = request.headers.get('content-type')
  const valid = mime === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : mime === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : mime === 'image/webp' ? bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' : false
  if (!valid || !mime) return NextResponse.json({ error: 'Choose a JPG, PNG, or WebP photo.' }, { status: 400 })

  try {
    const photo = await uploadPublicImage(bytes, mime, `odeon/staff/${access.tenantId}/${randomUUID()}`)
    return NextResponse.json({ url: photo.url }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'The photo could not be stored. Please retry or contact the administrator.' }, { status: 503 })
  }
}

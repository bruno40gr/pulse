import { createHash } from 'node:crypto'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'

const MAX_BYTES = 4 * 1024 * 1024
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp']

/**
 * Band picture upload. Staff choose a file; it is stored on the academy's
 * Cloudinary account and the returned URL is saved as the band picture. The
 * picture-link field stays available and uses the same stored value.
 */
export async function POST(request: Request) {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME
  const key = process.env.CLOUDINARY_API_KEY
  const secret = process.env.CLOUDINARY_API_SECRET
  if (!cloud || !key || !secret) return Response.json({ error: 'Photo uploads are not configured.' }, { status: 400 })
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.contactsManage })
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status })

  const type = request.headers.get('content-type') || ''
  if (!type.startsWith('multipart/form-data;')) return Response.json({ error: 'Choose a picture to upload.' }, { status: 400 })
  const declared = Number(request.headers.get('content-length') || 0)
  if (declared > MAX_BYTES + 64 * 1024) return Response.json({ error: 'Choose a JPG, PNG, or WebP up to 4 MB.' }, { status: 413 })

  let file: File | null = null
  try {
    const form = await request.formData()
    const value = form.get('file')
    if (value instanceof File) file = value
  } catch { return Response.json({ error: 'Choose a picture to upload.' }, { status: 400 }) }
  if (!file) return Response.json({ error: 'Choose a picture to upload.' }, { status: 400 })
  if (!ALLOWED.includes(file.type)) return Response.json({ error: 'Choose a JPG, PNG, or WebP up to 4 MB.' }, { status: 400 })
  if (file.size > MAX_BYTES) return Response.json({ error: 'Choose a JPG, PNG, or WebP up to 4 MB.' }, { status: 413 })

  const timestamp = Math.floor(Date.now() / 1000)
  const folder = 'bands'
  const signature = createHash('sha1').update(`folder=${folder}&timestamp=${timestamp}${secret}`).digest('hex')
  const body = new FormData()
  body.append('file', file)
  body.append('api_key', key)
  body.append('timestamp', String(timestamp))
  body.append('folder', folder)
  body.append('signature', signature)

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: 'POST', body })
  const result = await response.json().catch(() => null)
  const url = typeof result?.secure_url === 'string' ? result.secure_url : ''
  if (!response.ok || !url) return Response.json({ error: 'That picture could not be uploaded. Try again.' }, { status: 502 })
  return Response.json({ url })
}

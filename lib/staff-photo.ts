/**
 * A staff photo may only be a URL our own upload route produced. The staff list renders it
 * as an image, so accepting an arbitrary string would let a crafted record point at any host.
 */
export function staffPhotoUrl(value: unknown, cloud = process.env.CLOUDINARY_CLOUD_NAME || ''): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const trimmed = value.trim()
  if (trimmed.length > 500) return null
  let url: URL
  try { url = new URL(trimmed) } catch { return null }
  if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com') return null
  // The cloud segment is the first path part: /<cloud>/image/upload/...
  const segments = url.pathname.split('/').filter(Boolean)
  if (!cloud || segments[0] !== cloud || segments[1] !== 'image' || segments[2] !== 'upload') return null
  return trimmed
}

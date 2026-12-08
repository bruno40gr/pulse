import sharp from 'sharp'

/** Long edge sent to the vision model. Enough to describe a scene, far cheaper than the original. */
export const VISION_MAX_EDGE = 1024

export type VisionImage = { bytes: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' }

/**
 * Describing a photo costs tokens in proportion to its pixels, and a phone photo is far
 * larger than the model needs. Shrinks the long edge and re-encodes as JPEG, but keeps the
 * original whenever that is already the smaller of the two or cannot be read, so a
 * description never fails just because resizing did.
 */
export async function prepareVisionImage(bytes: Uint8Array, mime: VisionImage['mime']): Promise<VisionImage> {
  try {
    const resized = await sharp(Buffer.from(bytes))
      .resize({ width: VISION_MAX_EDGE, height: VISION_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 78 })
      .toBuffer()
    return resized.byteLength < bytes.byteLength ? { bytes: resized, mime: 'image/jpeg' } : { bytes: Buffer.from(bytes), mime }
  } catch {
    return { bytes: Buffer.from(bytes), mime }
  }
}

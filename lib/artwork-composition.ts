import sharp from 'sharp'
import type { LogoArea } from './logo-area'

/**
 * Proof that a generated artwork left room for the logo, measured on the artwork itself rather
 * than trusted from the prompt. The reserved rectangle must be an empty field, and no small
 * isolated mark may sit along the top edge where a stray logo would appear.
 */
const inkThreshold = 48

function medianOf(values: Uint8Array) {
  const histogram = new Uint32Array(256)
  for (const value of values) histogram[value] += 1
  const half = values.length / 2
  let seen = 0
  for (let level = 0; level < 256; level++) {
    seen += histogram[level]
    if (seen >= half) return level
  }
  return 128
}

function inkMask(pixels: Uint8Array, reference: number) {
  const mask = new Uint8Array(pixels.length)
  for (let index = 0; index < pixels.length; index++) mask[index] = Math.abs(pixels[index] - reference) > inkThreshold ? 1 : 0
  return mask
}

export async function logoAreaInk(artwork: Buffer, area: LogoArea) {
  // The artwork's own field is the reference, so a block or a headline in the reserved area
  // reads as ink even when it is a single flat colour.
  const field = await sharp(artwork).greyscale().resize({ width: 160 }).raw().toBuffer()
  const reference = medianOf(new Uint8Array(field))
  const { data, info } = await sharp(artwork)
    .extract({ left: area.x, top: area.y, width: area.width, height: area.height })
    .greyscale().raw().toBuffer({ resolveWithObject: true })
  const mask = inkMask(new Uint8Array(data), reference)
  let ink = 0
  for (const value of mask) ink += value
  return { fraction: ink / Math.max(1, info.width * info.height), width: info.width, height: info.height }
}

/**
 * Small marks that sit alone in the top band are stray logo fragments: a photo or a panel is
 * large and reaches further down, so it is not counted.
 */
export async function strayMarks(artwork: Buffer, bandHeight: number) {
  const meta = await sharp(artwork).metadata()
  // Blurring first merges photo texture into large regions, so only an isolated drawn mark
  // survives as a small component.
  const { data, info } = await sharp(artwork).extract({ left: 0, top: 0, width: meta.width ?? 1, height: bandHeight })
    .greyscale().blur(6).raw().toBuffer({ resolveWithObject: true })
  const pixels = new Uint8Array(data)
  const width = info.width
  const height = info.height
  const mask = inkMask(pixels, medianOf(pixels))
  // A stray logo is small next to the artwork; anything as large as a photo or panel is design.
  const limit = Math.round(width * (meta.height ?? height) * 0.02)
  const visited = new Uint8Array(mask.length)
  const marks: { area: number; touchesBandBottom: boolean }[] = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || visited[start]) continue
    let area = 0
    let touchesBandBottom = false
    const stack = [start]
    visited[start] = 1
    while (stack.length) {
      const index = stack.pop() as number
      area += 1
      const x = index % width
      const y = Math.floor(index / width)
      if (y >= height - 1) touchesBandBottom = true
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const next = ny * width + nx
        if (mask[next] && !visited[next]) { visited[next] = 1; stack.push(next) }
      }
    }
    marks.push({ area, touchesBandBottom })
  }
  return { count: marks.filter(mark => mark.area >= 24 && mark.area <= limit && !mark.touchesBandBottom).length, bandHeight }
}

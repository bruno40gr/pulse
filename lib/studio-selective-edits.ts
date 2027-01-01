export type Point = { x: number; y: number }
export type Box = Point & { width: number; height: number }
export type CopyField = 'headline' | 'supportingText' | 'ctaLabel' | 'footerText'

export function selection(a: Point, b: Point): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x) + 1, height: Math.abs(a.y - b.y) + 1 }
}

const hex = (rgb: number[]) => '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()
const rgbAt = (data: Uint8ClampedArray, i: number) => [data[i], data[i + 1], data[i + 2]]

// Only recolor the contiguous region under the pointer. Compare against the
// initial sample throughout the fill so gradients cannot drift into a photo.
export function recolorRegion(image: ImageData, seed: Point, color: string, tolerance = 30) {
  const { width, height, data } = image
  const start = seed.y * width + seed.x
  const [r, g, b] = rgbAt(data, start * 4)
  const [red, green, blue] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))
  const queue = new Uint32Array(width * height)
  const seen = new Uint8Array(queue.length)
  let count = 0
  function visit(pixel: number) {
    if (seen[pixel]) return
    seen[pixel] = 1
    const i = pixel * 4
    const dr = data[i] - r, dg = data[i + 1] - g, db = data[i + 2] - b
    if (!data[i + 3] || Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db)) > tolerance) return
    queue[count++] = pixel
    data[i] = red + dr
    data[i + 1] = green + dg
    data[i + 2] = blue + db
  }
  visit(start)
  for (let n = 0; n < count; n++) {
    const p = queue[n]
    if (p % width) visit(p - 1)
    if (p % width < width - 1) visit(p + 1)
    if (p >= width) visit(p - width)
    if (p < queue.length - width) visit(p + width)
  }
  return count
}

// Sample the perimeter rather than the center, where the old lettering is.
// Refuse a mixed background instead of painting a block over a photograph.
export function copyColors({ width, height, data }: ImageData) {
  const edge: number[][] = []
  const step = Math.max(1, Math.floor(Math.max(width, height) / 160))
  for (let x = 0; x < width; x += step) {
    edge.push(rgbAt(data, 4 * x), rgbAt(data, 4 * ((height - 1) * width + x)))
  }
  for (let y = 0; y < height; y += step) {
    edge.push(rgbAt(data, 4 * y * width), rgbAt(data, 4 * ((y + 1) * width - 1)))
  }
  const bg = [0, 1, 2].map(c => edge.map(pixel => pixel[c]).sort((a, b) => a - b)[Math.floor(edge.length / 2)])
  const distance = (rgb: number[]) => Math.max(...rgb.map((v, i) => Math.abs(v - bg[i])))
  if (edge.filter(pixel => distance(pixel) > 30).length > edge.length * 0.08) {
    throw new Error('Select the text with a little plain background around all four sides.')
  }
  const buckets = new Map<number, { sum: number[]; count: number }>()
  const stride = 4 * Math.max(1, Math.floor(width * height / 40000))
  for (let i = 0; i < data.length; i += stride) {
    const rgb = rgbAt(data, i)
    if (distance(rgb) < 50) continue
    const key = rgb.reduce((value, v) => value * 16 + (v >> 4), 0)
    const bucket = buckets.get(key) ?? { sum: [0, 0, 0], count: 0 }
    bucket.count++
    rgb.forEach((v, c) => { bucket.sum[c] += v })
    buckets.set(key, bucket)
  }
  const ink = [...buckets.values()].sort((a, b) => b.count - a.count)[0]
  const fallback = bg[0] * 0.3 + bg[1] * 0.6 + bg[2] * 0.1 > 140 ? '#111111' : '#FFFFFF'
  return { background: hex(bg), ink: ink ? hex(ink.sum.map(v => Math.round(v / ink.count))) : fallback }
}

export function replaceCopy(ctx: CanvasRenderingContext2D, box: Box, text: string, font: string,
  weight: number, align: 'left' | 'center' | 'right', ink?: string) {
  const { x, y, width, height } = box
  const sampled = copyColors(ctx.getImageData(x, y, width, height))
  ctx.save()
  try {
    ctx.beginPath()
    ctx.rect(x, y, width, height)
    ctx.clip()
    const layout = (size: number) => {
      ctx.font = `${weight} ${size}px "${font.replace(/["\\]/g, '')}", sans-serif`
      const lines: string[] = []
      for (const paragraph of text.split('\n')) {
        let line = ''
        for (const word of paragraph.trim().split(/\s+/)) {
          const next = line ? line + ' ' + word : word
          if (line && ctx.measureText(next).width > width - 4) {
            lines.push(line)
            line = word
          } else line = next
        }
        lines.push(line)
      }
      return lines
    }
    let lo = 1, hi = height
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      const lines = layout(mid)
      if (lines.length * mid * 1.1 <= height && lines.every(line => ctx.measureText(line).width <= width - 4)) lo = mid
      else hi = mid - 1
    }
    if (text && lo < 8) throw new Error('Shorten the copy or select a larger area.')
    const lines = layout(lo)
    ctx.fillStyle = sampled.background
    ctx.fillRect(x, y, width, height)
    ctx.fillStyle = ink || sampled.ink
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    const left = align === 'left' ? x + 2 : align === 'right' ? x + width - 2 : x + width / 2
    lines.forEach((line, i) => ctx.fillText(line, left, y + height / 2 + (i - (lines.length - 1) / 2) * lo * 1.1))
  } finally { ctx.restore() }
}

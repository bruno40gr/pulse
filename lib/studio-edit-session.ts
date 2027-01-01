import { logoArea } from './logo-area'
import { briefSnapshotKey, resolvePrototypeFormat, type PrototypeBrief, type PrototypeLayoutStyle, type PrototypePhoto, type PrototypeLogoSize } from './studio-image-prototype'
import { recolorRegion, replaceCopy, type Box, type CopyField, type Point } from './studio-selective-edits'

export type Artwork = {
  dataUrl: string
  width: number
  height: number
  effectiveLayout: Exclude<PrototypeLayoutStyle, 'auto'>
  snapshotKey: string
  brief: PrototypeBrief
  variant: number
  master?: string
  logoReserve?: number
  draftId?: string
  original?: Artwork
  edits?: Edit[]
}

export type Edit =
  | { kind: 'copy'; field: CopyField; box: Box; text: string; font: string; align: 'left' | 'center' | 'right'; ink?: string }
  | { kind: 'lettering'; field: CopyField; text: string; box: Box; patch: string }
  | { kind: 'photo'; crop?: { zoom: number; x: number; y: number }; box: Box; photo: PrototypePhoto; index: number; patch: string }
  | { kind: 'color'; point: Point; color: string; tolerance: number }
  | { kind: 'logo'; size: PrototypeLogoSize | 'off'; patch: string; box: Box }

export async function decode(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

// Retrieve only a verified rendition of the original master. Keep a patch,
// never a second full-size output, in the edit history.
export async function logoEdit(source: Artwork, tenant: string, size: PrototypeLogoSize | 'off'): Promise<Edit> {
  const format = resolvePrototypeFormat(source.brief)
  if (!format || !source.master || !source.draftId) throw new Error('The original logo layer is unavailable.')
  const response = await fetch('/api/website-content/flyer?tenant=' + encodeURIComponent(tenant), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'brand', kind: 'design', draftId: source.draftId, master: source.master,
      output: { platform: 'custom', width: source.width, height: source.height, use: format.use },
      includeLogo: size !== 'off', logoSize: size === 'off' ? source.brief.logoSize : size,
      logoReserve: source.logoReserve,
    }),
  })
  const result = await response.json()
  if (!response.ok || typeof result.image !== 'string') throw new Error(result.error || 'Could not place the logo.')
  const rendition = await decode(result.image)
  if (rendition.width !== source.width || rendition.height !== source.height) throw new Error('The logo layer has the wrong dimensions.')
  const box = logoArea(source, Math.max(source.logoReserve ?? 22, size === 'larger' ? 30 : 22) / 100)
  const patch = document.createElement('canvas')
  patch.width = box.width
  patch.height = box.height
  const ctx = patch.getContext('2d')
  if (!ctx) throw new Error('Preview is unavailable.')
  ctx.drawImage(rendition, -box.x, -box.y)
  return { kind: 'logo', size, patch: patch.toDataURL(), box }
}

export function editedBrief(original: PrototypeBrief, edits: Edit[]) {
  const brief = { ...original }
  for (const edit of edits) {
    if (edit.kind === 'copy' || edit.kind === 'lettering') brief[edit.field] = edit.text
    if (edit.kind === 'photo') {
      brief.photos = [...brief.photos]
      brief.photos[edit.index] = edit.photo
    }
    if (edit.kind === 'logo') {
      brief.includeLogo = edit.size !== 'off'
      if (edit.size !== 'off') brief.logoSize = edit.size
    }
  }
  return brief
}

export async function drawEdits(base: HTMLImageElement, edits: Edit[]) {
  const canvas = document.createElement('canvas')
  canvas.width = base.naturalWidth
  canvas.height = base.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Preview is unavailable.')
  ctx.drawImage(base, 0, 0)
  // Always start with the original and the latest logo before replaying local
  // edits. Toggling it twice cannot leave a larger logo behind or reset copy.
  const logo = edits.findLast(edit => edit.kind === 'logo')
  if (logo?.kind === 'logo') ctx.drawImage(await decode(logo.patch), logo.box.x, logo.box.y)
  for (const edit of edits) {
    if (edit.kind === 'photo' || edit.kind === 'lettering') {
      const { x, y, width, height } = edit.box
      ctx.drawImage(await decode(edit.patch), x, y, width, height)
    }
    if (edit.kind === 'color') {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
      recolorRegion(pixels, edit.point, edit.color, edit.tolerance)
      ctx.putImageData(pixels, 0, 0)
    }
    if (edit.kind === 'copy') {
      const weight = edit.field === 'headline' ? 800 : edit.field === 'ctaLabel' ? 700 : 500
      replaceCopy(ctx, edit.box, edit.text, edit.font, weight, edit.align, edit.ink)
    }
  }
  return canvas
}

export function applyEdits(source: Artwork, edits: Edit[], canvas: HTMLCanvasElement): Artwork {
  const original = source.original ?? source
  if (!edits.length) return original
  const brief = editedBrief(original.brief, edits)
  const dataUrl = canvas.toDataURL('image/png')
  if (!dataUrl.startsWith('data:image/png;')) throw new Error('Could not export at the original size.')
  return { ...original, original, edits, dataUrl, brief, snapshotKey: briefSnapshotKey(brief) }
}

export async function checkPhotos(source: Artwork, photos: PrototypePhoto[]) {
  const use = resolvePrototypeFormat(source.brief)?.use
  for (const photo of photos) {
    if (photo.source !== 'library') continue
    if (!use || !photo.url.startsWith('/api/website-content/assets?') ||
      !(await fetch(photo.url + '&use=' + encodeURIComponent(use), { method: 'HEAD', cache: 'no-store' })).ok) {
      throw new Error('A photo is no longer approved for this use. Choose another photo.')
    }
  }
}

export function photoPatch(image: HTMLImageElement, box: Box, zoom: number, x: number, y: number) {
  const canvas = document.createElement('canvas')
  canvas.width = box.width
  canvas.height = box.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Photo preview unavailable.')
  const scale = Math.max(box.width / image.naturalWidth, box.height / image.naturalHeight) * zoom
  const w = image.naturalWidth * scale, h = image.naturalHeight * scale
  ctx.drawImage(image, (box.width - w) * x / 100, (box.height - h) * y / 100, w, h)
  return canvas
}

export async function letteringEdit(source: Artwork, tenant: string, canvas: HTMLCanvasElement, box: Box,
  field: CopyField, text: string): Promise<Edit> {
  const original = source.original ?? source
  const format = resolvePrototypeFormat(original.brief)
  if (!format || !source.master || !source.draftId) throw new Error('The original design is unavailable.')
  const photos = [...new Set([...original.brief.photos, ...source.brief.photos]
    .filter(photo => photo.source === 'library').map(photo => photo.url))]
  const area = document.createElement('canvas')
  area.width = box.width
  area.height = box.height
  const ctx = area.getContext('2d')
  if (!ctx) throw new Error('Preview is unavailable.')
  ctx.drawImage(canvas, -box.x, -box.y)
  const response = await fetch('/api/website-content/flyer?tenant=' + encodeURIComponent(tenant), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'artwork', kind: 'design', draftId: source.draftId, master: source.master, permission: true,
      output: { platform: 'custom', width: source.width, height: source.height, use: format.use },
      layoutStyle: 'auto', title: original.brief.headline, supportingText: '', cta: '', location: '', prompt: '',
      photos, oldText: source.brief[field], replacement: text, copyArea: area.toDataURL('image/jpeg', 0.96),
    }),
  })
  const result = await response.json()
  if (!response.ok || typeof result.image !== 'string') throw new Error(result.error || 'The edit failed. Your design is unchanged.')
  return { kind: 'lettering', field, text, box, patch: result.image }
}

// Transfer only this session's new edits. Each rendition keeps its own base and prior edits.
export async function adaptEdits(source: Artwork, target: Artwork, changes: Edit[], tenant: string) {
  const base = target.original ?? target
  const sx = target.width / source.width, sy = target.height / source.height
  const mapPoint = (p: Point) => ({
    x: Math.min(target.width - 1, Math.round(p.x * sx)),
    y: Math.min(target.height - 1, Math.round(p.y * sy)),
  })
  const edits = [...(target.edits ?? [])]
  await checkPhotos(target, editedBrief(target.brief, changes).photos)
  for (const change of changes) {
    if (change.kind === 'lettering') throw new Error('AI lettering needs a separate edit for each size.')
    if (change.kind === 'logo') {
      edits.push(await logoEdit(base, tenant, change.size))
    } else if (change.kind === 'color') {
      edits.push({ ...change, point: mapPoint(change.point) })
    } else {
      const start = mapPoint(change.box)
      const box = { ...start,
        width: Math.min(target.width - start.x, Math.max(1, Math.round(change.box.width * sx))),
        height: Math.min(target.height - start.y, Math.max(1, Math.round(change.box.height * sy))),
      }
      if (change.kind === 'copy') edits.push({ ...change, box })
      else {
        const { zoom, x, y } = change.crop ?? { zoom: 100, x: 50, y: 50 }
        const patch = photoPatch(await decode(change.photo.url), box, zoom / 100, x, y).toDataURL()
        edits.push({ ...change, box, patch })
      }
    }
  }
  return applyEdits(target, edits, await drawEdits(await decode(base.dataUrl), edits))
}

import { articleCover, type StudioDraft } from './content-studio'

export const photoUses = [
  { value: 'website', label: 'Website' },
  { value: 'print', label: 'Print' },
  { value: 'social', label: 'Organic social' },
  { value: 'advertising', label: 'Paid ads' },
] as const
export type PhotoUse = typeof photoUses[number]['value']

export const photoRatios = [
  { value: 'landscape', label: 'Landscape (16:9)', width: 16, height: 9 },
  { value: 'portrait', label: 'Portrait (4:5)', width: 4, height: 5 },
  { value: 'square', label: 'Square (1:1)', width: 1, height: 1 },
] as const

export const photoTypes = ['image/jpeg', 'image/png', 'image/webp']
export const maxPhotoBytes = 4 * 1024 * 1024

export type PhotoCrop = { ratio: typeof photoRatios[number]['value']; x: number; y: number }
export type StudentPhoto = {
  id: string
  revision: string
  title: string
  tags: string[]
  approved_uses: PhotoUse[]
  effective_uses?: PhotoUse[]
  approval_note: string
}
export type PhotoUsage = { id: string; title: string; kind: string; in_draft: boolean; published: boolean }

export function photoLibraryUrl(tenant: string, options: { approved?: boolean; id?: string; view?: 'image' | 'usage'; use?: PhotoUse; studio?: boolean } = {}) {
  const query = new URLSearchParams({ tenant })
  if (options.approved) query.set('approved', 'true')
  if (options.id) query.set('id', options.id)
  if (options.use) query.set('use', options.use)
  if (options.view) query.set('view', options.view)
  if (options.studio) query.set('action', 'studio')
  return `/api/student-photos?${query}`
}

export function photoCropPath(tenant: string, id: string) {
  return `/api/website-content/assets?tenant=${tenant}&crop=${id}`
}

export function photoCropId(path: string, tenant: string) {
  const prefix = photoCropPath(tenant, '')
  if (!path.startsWith(prefix)) return null
  const id = path.slice(prefix.length)
  return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ? id : null
}

export function photoPaths(item: { image?: string; artworkImage?: string; bodyImages?: { src: string }[] }) {
  return [item.image || '', item.artworkImage || '', ...(item.bodyImages || []).map(image => image.src)]
}

export function visiblePhotoPaths(item: Parameters<typeof photoPaths>[0] & Pick<StudioDraft, 'kind' | 'flyerOutput'>) {
  return item.kind === 'article'
    ? [articleCover(item).src, ...(item.bodyImages || []).map(image => image.src)]
    : [item.artworkImage || item.image || '']
}

export function readPhotoCrop(input: unknown): PhotoCrop {
  if (!input || typeof input !== 'object') throw new Error('Choose a photo crop.')
  const { ratio, x, y } = input as Record<string, unknown>
  const preset = photoRatios.find(option => option.value === ratio)
  if (!preset || typeof x !== 'number' || typeof y !== 'number' || ![x, y].every(value => Number.isInteger(value) && value >= 0 && value <= 100)) {
    throw new Error('Choose a crop size and position.')
  }
  return { ratio: preset.value, x, y }
}

export function cropRectangle(width: number, height: number, crop: PhotoCrop) {
  const preset = photoRatios.find(option => option.value === crop.ratio) ?? photoRatios[0]
  const aspect = preset.width / preset.height
  const outputWidth = Math.max(1, Math.min(width, Math.round(height * aspect)))
  const outputHeight = Math.max(1, Math.min(height, Math.round(width / aspect)))
  return {
    width: outputWidth,
    height: outputHeight,
    left: Math.round((width - outputWidth) * crop.x / 100),
    top: Math.round((height - outputHeight) * crop.y / 100),
  }
}

export function matchesPhoto(photo: Pick<StudentPhoto, 'title' | 'tags'>, search: string) {
  const text = [photo.title, ...photo.tags].join(' ').toLowerCase()
  return search.trim().toLowerCase().split(/\s+/).every(term => text.includes(term))
}

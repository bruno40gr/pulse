import { photoUses, type PhotoUse } from './student-photos'

const feed = { id: 'feed', label: 'Portrait feed', width: 1080, height: 1350 }
const square = { id: 'square', label: 'Square feed', width: 1080, height: 1080 }
const vertical = { id: 'vertical', label: 'Full-screen vertical', width: 1080, height: 1920 }

export const flyerPlatforms = [
  { id: 'website', label: 'Website', use: 'website', sizes: [
    { ...feed, label: 'Portrait artwork' },
    { id: 'article-cover', label: 'Article cover', width: 1200, height: 675 },
    { id: 'banner', label: 'Website banner', width: 1600, height: 900 },
  ] },
  { id: 'print', label: 'Print', use: 'print', sizes: [{ id: 'letter', label: 'US Letter', width: 2550, height: 3300 }] },
  { id: 'instagram', label: 'Instagram', use: 'social', sizes: [feed, square, { ...vertical, label: 'Story / Reels cover' }] },
  { id: 'instagram-ad', label: 'Instagram ad', use: 'advertising', sizes: [feed, square, { ...vertical, label: 'Stories / Reels placement' }] },
  { id: 'facebook-ad', label: 'Facebook ad', use: 'advertising', sizes: [square, feed, { id: 'landscape', label: 'Landscape feed', width: 1200, height: 628 }, { ...vertical, label: 'Stories placement' }] },
  { id: 'tiktok', label: 'TikTok', use: 'social', sizes: [vertical] },
] as const

export type FlyerOutput =
  | { platform: typeof flyerPlatforms[number]['id']; size: string }
  | { platform: 'custom'; width: number; height: number; use: PhotoUse }

export const defaultFlyerOutput: FlyerOutput = { platform: 'print', size: 'letter' }
export const websiteFlyerOutput: FlyerOutput = { platform: 'website', size: 'feed' }
export function websiteOutputFor(kind: string): FlyerOutput {
  if (kind === 'article') return { platform: 'website', size: 'article-cover' }
  if (kind === 'deadline') return { platform: 'website', size: 'banner' }
  return websiteFlyerOutput
}
export const instagramFeedFlyerOutput: FlyerOutput = { platform: 'instagram', size: 'feed' }
export const minFlyerEdge = 128
export const maxFlyerEdge = 4096
const maxFlyerArea = 16_000_000

export function flyerFormat(output: FlyerOutput = defaultFlyerOutput) {
  if (output.platform === 'custom') {
    const { width, height, use } = output
    return [width, height].every(value => Number.isInteger(value) && value >= minFlyerEdge && value <= maxFlyerEdge)
      && width * height <= maxFlyerArea ? { width, height, use, label: 'Custom' } : null
  }
  const platform = flyerPlatforms.find(platform => platform.id === output.platform)
  const size = platform?.sizes.find(size => size.id === output.size)
  return platform && size ? { width: size.width, height: size.height, use: platform.use, label: size.label } : null
}

/**
 * The four approved output shapes. Each carries its own pixel size so the choice is
 * readable without knowing platform vocabulary.
 */
export const flyerDimensionPresets = [
  { id: 'square', label: 'Square', width: 1080, height: 1080 },
  { id: 'portrait', label: 'Portrait', width: 1080, height: 1350 },
  { id: 'story', label: 'Story/Reel', width: 1080, height: 1920 },
] as const

export type FlyerDimension = typeof flyerDimensionPresets[number]['id'] | 'custom'

/** The chosen shape follows the pixel size, because that is all this control changes. */
export function flyerDimension(output: FlyerOutput = defaultFlyerOutput): FlyerDimension {
  const format = flyerFormat(output)
  const preset = flyerDimensionPresets.find(option => format?.width === option.width && format?.height === option.height)
  return preset?.id ?? 'custom'
}

/** Every use a Studio placement can produce. A Studio upload is approved for all of them. */
export const studioPhotoUses: PhotoUse[] = [...new Set(flyerPlatforms.map(platform => platform.use))]
export const studioApprovalNote = 'Uploaded in Studio and approved for website, print, social and advertising use.'

/** Every platform size as plain data, so one lookup serves every platform. */
function platformSizes() {
  return flyerPlatforms.map(platform => ({ id: platform.id as string,
    sizes: platform.sizes.map(size => ({ id: size.id as string, width: size.width, height: size.height })) }))
}

/**
 * A dimension changes the pixel size only. The platform, placement and intended use are
 * kept: when the chosen platform already offers the size, its own placement is selected,
 * and when it does not, the size becomes custom with the same intended use. Nothing ever
 * switches platform behind the user's back.
 */
export function flyerOutputForDimension(output: FlyerOutput, dimension: FlyerDimension): FlyerOutput {
  const current = flyerFormat(output)
  const use = current?.use ?? 'website'
  if (dimension === 'custom') {
    return { platform: 'custom', width: current?.width ?? 1080, height: current?.height ?? 1350, use }
  }
  const preset = flyerDimensionPresets.find(option => option.id === dimension)
  if (!preset) return output
  if (output.platform !== 'custom') {
    const own = platformSizes().find(platform => platform.id === output.platform)
    const ownSize = own?.sizes.find(size => size.width === preset.width && size.height === preset.height)
    if (own && ownSize) return { platform: own.id as typeof flyerPlatforms[number]['id'], size: ownSize.id }
  }
  return { platform: 'custom', width: preset.width, height: preset.height, use }
}

export function parseFlyerOutput(input: unknown): FlyerOutput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Choose a flyer size.')
  const raw = input as Record<string, unknown>
  if (raw.platform === 'custom') {
    const { width, height } = raw
    const use = photoUses.find(option => option.value === raw.use)?.value
    if (typeof width !== 'number' || typeof height !== 'number' || !use) {
      throw new Error('Enter a valid custom size and intended use.')
    }
    const output = { platform: 'custom' as const, width, height, use }
    if (!flyerFormat(output)) throw new Error('Use 128 to 4,096 pixels per side, up to 16 million pixels.')
    return output
  }
  const platform = flyerPlatforms.find(platform => platform.id === raw.platform)
  if (platform && typeof raw.size === 'string' && platform.sizes.some(size => size.id === raw.size)) return { platform: platform.id, size: raw.size }
  throw new Error('Choose an available placement and size.')
}

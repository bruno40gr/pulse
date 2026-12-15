import { brandPaletteDirection, brandTypographyDirection, emptyBrandDesign, type BrandDesign, type BrandRenderContext } from './brand-portal'

/** Brand data the video renderer receives, built once from the shared configuration. */
export type VideoBrandSettings = {
  brand_voice?: string; brand_markdown?: string; brand_writing_examples?: string
  logo_on_white_url?: string; logo_on_dark_url?: string
}
export function videoBrandContext(settings: VideoBrandSettings | null, design: Partial<BrandDesign> | null): BrandRenderContext {
  const resolved = { ...emptyBrandDesign, ...(design ?? {}) } as BrandDesign
  return {
    design: resolved,
    voice: settings?.brand_voice ?? '',
    writingExamples: settings?.brand_writing_examples ?? '',
    guidelines: settings?.brand_markdown ?? '',
    logos: { onWhite: settings?.logo_on_white_url ?? '', onDark: settings?.logo_on_dark_url ?? '' },
    typeDirection: brandTypographyDirection(resolved),
    paletteDirection: brandPaletteDirection(resolved),
  }
}

/** Video Studio stores links and edit decisions; source files stay in their library. */
export const videoPlatforms = [
  { id: 'instagram', label: 'Instagram', placements: [
    { id: 'reel', label: 'Reel / Story', width: 1080, height: 1920 },
    { id: 'feed', label: 'Portrait feed', width: 1080, height: 1350 },
    { id: 'square', label: 'Square feed', width: 1080, height: 1080 },
  ] },
  { id: 'instagram-ad', label: 'Instagram ad', placements: [{ id: 'reel', label: 'Reels / Stories', width: 1080, height: 1920 }, { id: 'square', label: 'Square feed', width: 1080, height: 1080 }] },
  { id: 'facebook-ad', label: 'Facebook ad', placements: [{ id: 'feed', label: 'Landscape feed', width: 1920, height: 1080 }, { id: 'story', label: 'Story', width: 1080, height: 1920 }] },
  { id: 'tiktok', label: 'TikTok', placements: [{ id: 'vertical', label: 'Vertical video', width: 1080, height: 1920 }] },
] as const

export type VideoSource = { id: string; name: string; url: string; kind: 'drive-folder' | 'drive-file' | 'video' }
export type VideoBrief = {
  name: string; platform: string; placement: string; duration: number
  type: string; direction: string; headline: string; supportingText: string; cta: string; includeLogo: boolean
  sources: VideoSource[]; inspiration: { url: string; notes: string }[]
}
export type VideoRefinement = {
  pace?: 'slower' | 'balanced' | 'faster'
  focus?: 'performance' | 'students' | 'teacher'
  captions?: 'minimal' | 'key-lines' | 'full'
  audio?: 'original' | 'music' | 'balanced'
  notes: string
}
export type VideoCut = { id: string; src: string; width: number; height: number; duration: number }
export type VideoSession = { brief: VideoBrief; cut?: VideoCut; renderedBrief?: VideoBrief; previous?: { cut: VideoCut; brief: VideoBrief }; pendingRefinement?: VideoRefinement; approved: boolean }

export function newVideoSession(): VideoSession {
  return { brief: { name: '', platform: 'instagram', placement: 'reel', duration: 30, type: 'performance',
    direction: '', headline: '', supportingText: '', cta: '', includeLogo: true, sources: [], inspiration: [] }, approved: false }
}

export function videoFormat(brief: Pick<VideoBrief, 'platform' | 'placement'>) {
  return videoPlatforms.find(platform => platform.id === brief.platform)?.placements.find(placement => placement.id === brief.placement)
}

export function videoLink(value: string): { url: string; kind: VideoSource['kind'] } | null {
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' || url.username || url.password) return null
    if (url.hostname === 'drive.google.com') {
      if (/^\/drive\/(?:u\/\d+\/)?folders\/[\w-]+/.test(url.pathname)) return { url: url.href, kind: 'drive-folder' }
      if (/^\/file\/d\/[\w-]+/.test(url.pathname) || (url.pathname === '/open' && /^[\w-]+$/.test(url.searchParams.get('id') ?? ''))) return { url: url.href, kind: 'drive-file' }
      return null
    }
    if (/\.(mp4|mov|webm)$/i.test(url.pathname)) return { url: url.href, kind: 'video' }
    return null
  } catch { return null }
}

export function inspirationUrl(value: string) {
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch { return null }
}

export function videoBriefKey(brief: VideoBrief) {
  return JSON.stringify([brief.name, brief.platform, brief.placement, brief.duration, brief.type,
    brief.direction, brief.headline, brief.supportingText, brief.cta, brief.includeLogo,
    brief.sources.map(source => [source.id, source.name, source.url, source.kind]), brief.inspiration.map(item => [item.url, item.notes])])
}

export function videoNeedsRender(session: VideoSession) {
  return !session.cut || !session.renderedBrief || videoBriefKey(session.brief) !== videoBriefKey(session.renderedBrief)
}

export function videoBriefErrors(brief: VideoBrief) {
  const errors: string[] = []
  if (!brief.name.trim()) errors.push('Enter a video name.')
  if (!videoFormat(brief)) errors.push('Choose a platform and placement.')
  if (!Number.isInteger(brief.duration) || brief.duration < 5 || brief.duration > 120) errors.push('Choose a duration from 5 to 120 seconds.')
  if (!brief.sources.length) errors.push('Add a footage link.')
  return errors
}

const directions = {
  slower: 'Use a slower pace with longer shots.', balanced: 'Use a balanced pace.', faster: 'Use a faster pace with shorter shots.',
  performance: 'Focus on musical performances.', students: 'Focus on students making music.', teacher: 'Focus on the teacher and instruction.',
  minimal: 'Use minimal captions.', 'key-lines': 'Caption the key lines.', full: 'Caption all spoken dialogue.',
  original: 'Prioritize the original recorded audio.', music: 'Prioritize background music while keeping important dialogue audible.',
}
export function videoRefinementInstructions(refinement: VideoRefinement) {
  return [refinement.pace && directions[refinement.pace], refinement.focus && directions[refinement.focus],
    refinement.captions && directions[refinement.captions], refinement.audio && (refinement.audio === 'balanced'
      ? 'Balance original audio and background music.' : directions[refinement.audio]), refinement.notes.trim()].filter(Boolean).join(' ')
}

export function validVideoCut(value: unknown): value is VideoCut {
  if (!value || typeof value !== 'object') return false
  const cut = value as VideoCut
  return typeof cut.id === 'string' && typeof cut.src === 'string' && !!inspirationUrl(cut.src) &&
    Number.isInteger(cut.width) && cut.width > 0 && cut.width <= 4096 && Number.isInteger(cut.height) && cut.height > 0 && cut.height <= 4096 &&
    Number.isFinite(cut.duration) && cut.duration > 0 && cut.duration <= 120
}

/** Validate browser storage before URLs are ever attached to a player or external link. */
export function parseVideoSession(value: unknown): VideoSession | null {
  if (!value || typeof value !== 'object') return null
  const input = value as VideoSession
  const brief = (candidate: unknown): candidate is VideoBrief => {
    if (!candidate || typeof candidate !== 'object') return false
    const b = candidate as VideoBrief
    return ['name', 'type', 'direction', 'headline', 'supportingText', 'cta'].every(key => typeof b[key as keyof VideoBrief] === 'string' && String(b[key as keyof VideoBrief]).length <= 2000) &&
      !!videoFormat(b) && Number.isInteger(b.duration) && b.duration >= 5 && b.duration <= 120 && typeof b.includeLogo === 'boolean' &&
      Array.isArray(b.sources) && b.sources.length <= 20 && b.sources.every(source => source && typeof source.id === 'string' && typeof source.name === 'string' && source.name.length <= 200 && videoLink(source.url)?.kind === source.kind) &&
      Array.isArray(b.inspiration) && b.inspiration.length <= 10 && b.inspiration.every(item => item && !!inspirationUrl(item.url) && typeof item.notes === 'string' && item.notes.length <= 1000)
  }
  if (!brief(input.brief) || typeof input.approved !== 'boolean') return null
  if (input.cut && (!validVideoCut(input.cut) || !brief(input.renderedBrief))) return null
  if (input.previous && (!validVideoCut(input.previous.cut) || !brief(input.previous.brief))) return null
  if (input.pendingRefinement) {
    const refinement = input.pendingRefinement
    if (typeof refinement.notes !== 'string' || refinement.notes.length > 1000) return null
    for (const [key, options] of Object.entries({ pace: ['slower', 'balanced', 'faster'], focus: ['performance', 'students', 'teacher'],
      captions: ['minimal', 'key-lines', 'full'], audio: ['original', 'music', 'balanced'] })) {
      const choice = refinement[key as keyof VideoRefinement]
      if (choice !== undefined && !options.includes(choice)) return null
    }
  }
  return { brief: input.brief, cut: input.cut, renderedBrief: input.renderedBrief, previous: input.previous,
    pendingRefinement: input.pendingRefinement,
    approved: input.approved && !videoNeedsRender(input) && !(input.pendingRefinement && videoRefinementInstructions(input.pendingRefinement)) }
}

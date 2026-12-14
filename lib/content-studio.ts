import type { FlyerOutput } from './flyer-formats'
import type { FlyerDirection, FlyerTypography } from './flyer-direction'
import type { TemplateCategory, TemplateReference } from './flyer-templates'
import { canonicalCommunityUrl } from './community-posts'

export type ContentKind = 'event' | 'deadline' | 'announcement' | 'article' | 'social' | 'design'
export function supportsFlyer(kind: unknown): kind is Exclude<ContentKind, 'social'> {
  return kind === 'event' || kind === 'announcement' || kind === 'design' || kind === 'deadline' || kind === 'article'
}

export type StudioDraft = {
  id: string
  kind: ContentKind
  status: 'draft' | 'published' | 'archived'
  hasPublishedVersion?: boolean
  title: string
  summary: string
  body: string
  date: string
  time: string
  location: string
  expires: string
  category: string
  credit: string
  image: string
  imageAlt: string
  imageFileName?: string
  imageFileType?: string
  artworkBrief?: string
  artworkImage?: string
  /** The same composition without the official logo, sent as the base for revisions. */
  artworkMaster?: string
  /** The provider's own output, kept privately so raw and processed can be compared. */
  artworkRaw?: string
  /** Which generation attempt produced the artwork, master and raw output. */
  artworkAttempt?: string
  artworkAlt?: string
  artworkFileName?: string
  artworkFileType?: string
  imageLayout?: 'separate' | 'overlay'
  artwork: 'template' | 'upload'
  output: 'digital' | 'print'
  template: 'crimson' | 'teal' | 'yellow'
  ctaLabel: string
  ctaUrl: string
  socialUrl: string
  permission: boolean
  featured: boolean
  publishedAt: string
  publicationDate?: string
  bodyImages?: { src: string; alt: string; caption?: string }[]
  includeLogo?: boolean
  studioPaletteKey?: string
  logoSize?: 'smaller' | 'standard' | 'larger'
  /** Percentage of the artwork width reserved for the official logo. */
  logoReserve?: number
  eventTheme?: EventTheme | 'auto'
  posterLayout?: 'stage' | 'instruments' | 'portrait' | 'ensemble' | 'workshop'
  designId?: EventTheme
  flyerOutput?: FlyerOutput
  flyerDirection?: FlyerDirection
  flyerTemplate?: string
  flyerTypography?: FlyerTypography
  flyerStyle?: number
  flyerPhotoShare?: number
  flyerBackgroundColor?: string
  flyerAccentColor?: string
  flyerHeadline?: string
  flyerSupportingText?: string
  flyerPhotoX?: number
  flyerPhotoY?: number
  flyerGenerated?: boolean
  designReview?: 'draft' | 'approved'
  styleReferences?: { name: string; image: string }[]
  designVersion?: { originalId: string; number: number }
  isDesignTemplate?: true
  templateCategories?: TemplateCategory[]
  templateApproval?: 'draft'
  templateReference?: TemplateReference
}

export type EventTheme = 'showcase' | 'camp' | 'open-mic' | 'concert' | 'songwriting'
export const eventThemes: { id: EventTheme; label: string; layout: NonNullable<StudioDraft['posterLayout']>; background: string; foreground: string }[] = [
  { id: 'showcase', label: 'Student showcase', layout: 'stage', background: '#171717', foreground: '#FFFFFF' },
  { id: 'camp', label: 'Band camp', layout: 'instruments', background: '#DCFA38', foreground: '#111111' },
  { id: 'open-mic', label: 'Open mic', layout: 'portrait', background: '#111111', foreground: '#FFFFFF' },
  { id: 'concert', label: 'Community concert', layout: 'ensemble', background: '#FF701C', foreground: '#111111' },
  { id: 'songwriting', label: 'Songwriting workshop', layout: 'workshop', background: '#8CD8FA', foreground: '#111111' },
]

export function suggestedEventTheme(title: string, summary = ''): EventTheme {
  const text = `${title} ${summary}`.toLowerCase()
  if (/songwrit|compos|lyric/.test(text)) return 'songwriting'
  if (/open[ -]?mic|jam session/.test(text)) return 'open-mic'
  if (/camp/.test(text)) return 'camp'
  if (/concert|rocklin|community show/.test(text)) return 'concert'
  return 'showcase'
}

export function eventTreatment(draft: StudioDraft) {
  const theme = draft.designId || (!draft.eventTheme || draft.eventTheme === 'auto' ? suggestedEventTheme(draft.title, draft.summary) : draft.eventTheme)
  return eventThemes.find(item => item.id === theme) || eventThemes[0]
}

export const eventTimes = Array.from({ length: 48 }, (_, index) => {
  const hour = Math.floor(index / 2)
  const minute = index % 2 ? '30' : '00'
  return { value: `${String(hour).padStart(2, '0')}:${minute}`, label: `${hour % 12 || 12}:${minute} ${hour < 12 ? 'AM' : 'PM'}` }
})

export function posterLogoFilter(foreground: string) {
  return foreground === '#FFFFFF' ? 'brightness(0) invert(1)' : 'brightness(0)'
}

export const contentKinds: { kind: ContentKind; label: string; description: string }[] = [
  { kind: 'event', label: 'Event', description: 'Recitals, concerts, and academy gatherings.' },
  { kind: 'deadline', label: 'Deadline', description: 'Registration dates and things families need to act on.' },
  { kind: 'announcement', label: 'Announcement', description: 'A front-desk notice or news for our families.' },
  { kind: 'article', label: 'Article', description: 'An image-led story from around Headliner.' },
  { kind: 'social', label: 'Social post', description: 'Curate an Instagram or TikTok post.' },
]

export function newStudioDraft(kind: ContentKind): StudioDraft {
  return { id: crypto.randomUUID(), kind, status: 'draft', title: '', summary: '', body: '', date: '', time: '', location: '', expires: '', category: '', credit: '', image: '', imageAlt: '', artwork: 'template', output: 'digital', template: 'crimson', ctaLabel: '', ctaUrl: '', socialUrl: '', permission: false, featured: false, publishedAt: '', includeLogo: true, imageLayout: 'separate' }
}

export function nextDesignVersion(draft: StudioDraft, designs: StudioDraft[]) {
  const originalId = draft.designVersion?.originalId ?? draft.id
  const latestNumber = designs.reduce((latest, design) => {
    const version = design.designVersion
    return version?.originalId === originalId ? Math.max(latest, version.number) : latest
  }, draft.designVersion?.number ?? 1)

  return {
    ...draft,
    id: crypto.randomUUID(),
    status: 'draft' as const,
    hasPublishedVersion: false,
    publishedAt: '',
    slug: undefined,
    designReview: 'draft' as const,
    designVersion: { originalId, number: latestNumber + 1 },
  }
}

/**
 * Another size keeps the photo, copy, template and design direction, and starts with no
 * artwork, so the original keeps its own file and nothing is presented as the new output
 * until a generation succeeds.
 */
export function anotherSizeDraft(draft: StudioDraft, designs: StudioDraft[]): StudioDraft {
  return {
    ...nextDesignVersion(draft, designs),
    artworkImage: undefined,
    artworkMaster: undefined,
    artworkRaw: undefined,
    artworkAttempt: undefined,
    artworkBrief: undefined,
    flyerGenerated: false,
  }
}

export function websiteStatus(item: Pick<StudioDraft, 'status' | 'hasPublishedVersion'>) {
  if (item.hasPublishedVersion) return item.status === 'published' ? 'Published on website' : 'Published on website · draft edits not published'
  return item.status === 'archived' ? 'Archived · not on website' : 'Not published on website'
}

export function studioSteps(kind: ContentKind) {
  return [`${contentKinds.find(item => item.kind === kind)!.label} Details`, 'Design', 'Publish']
}

const articleCoverRequired = 'Supply an article image.'

export function articleCover(draft: Partial<Pick<StudioDraft, 'image' | 'imageAlt' | 'artworkImage' | 'artworkAlt' | 'flyerOutput'>>) {
  if (draft.artworkImage) return { src: draft.artworkImage, alt: draft.artworkAlt ?? '' }
  return draft.flyerOutput ? { src: '', alt: '' } : { src: draft.image ?? '', alt: draft.imageAlt ?? '' }
}

export function studioStepErrors(draft: StudioDraft, step: number): string[] {
  const banner = ['event', 'deadline', 'announcement'].includes(draft.kind)
  if (step === 0) {
    const details = { ...draft, artwork: 'template' as const, image: '', artworkImage: '' }
    return publishErrors(details).filter(error => error !== articleCoverRequired)
  }
  if (banner && draft.artwork === 'upload') {
    if (!(draft.artworkImage ?? draft.image)) return ['Upload artwork or choose a template.']
    return (draft.artworkAlt ?? draft.imageAlt).trim() ? [] : ['Describe the image for accessibility.']
  }
  if (draft.kind === 'article' && (draft.artwork === 'upload' || !draft.flyerOutput)) {
    const cover = articleCover(draft)
    return !cover.src ? [articleCoverRequired] : cover.alt.trim() ? [] : ['Describe the image for accessibility.']
  }
  return draft.image && !draft.imageAlt.trim() ? ['Describe the image for accessibility.'] : []
}

export function placements(draft: StudioDraft): string[] {
  if (draft.kind === 'article') return ['Around Headliner', 'Full story page']
  if (draft.kind === 'social') return draft.featured ? ['From Our Community'] : ['Community library']
  return draft.kind === 'announcement' ? ['Bulletin Board'] : ['Calendar', 'Bulletin Board']
}

export function safeCta(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch { return false }
}

export function publishErrors(draft: StudioDraft, featuredCount = 0): string[] {
  const errors: string[] = []
  if (!draft.title.trim()) errors.push('Add a title.')
  if (draft.kind === 'event' || draft.kind === 'deadline') {
    const date = new Date(`${draft.date}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== draft.date) errors.push('Add a valid calendar date.')
    if (draft.kind === 'event' && !eventTimes.some(option => option.value === draft.time)) errors.push('Choose an event time.')
  }
  if (draft.kind === 'article') {
    if (!draft.body.trim()) errors.push('Write the article body.')
    if (!articleCover(draft).src) errors.push(articleCoverRequired)
  }
  const banner = ['event', 'deadline', 'announcement'].includes(draft.kind)
  const { src: image, alt: imageAlt } = draft.kind === 'article' ? articleCover(draft) :
    banner && draft.artwork === 'upload' ? { src: draft.artworkImage ?? draft.image, alt: draft.artworkAlt ?? draft.imageAlt } :
      { src: draft.image, alt: draft.imageAlt }
  if (draft.artwork === 'upload' && !image && banner) errors.push('Upload artwork or choose a template.')
  if (image && !imageAlt.trim()) errors.push('Describe the image for accessibility.')
  if (draft.kind === 'article' && (draft.ctaLabel.trim() || draft.ctaUrl.trim())) {
    if (!draft.ctaLabel.trim() || !safeCta(draft.ctaUrl)) errors.push('Add the text to display and a complete https:// link in “Add a text link”, or remove the link.')
  }
  if (draft.kind === 'social') {
    try { canonicalCommunityUrl(draft.socialUrl) } catch (error) { errors.push((error as Error).message) }
    if (!draft.permission) errors.push('Confirm permission to feature this social post.')
    if (draft.featured && featuredCount >= 4) errors.push('The homepage has four social selections. Remove one first.')
  }
  return errors
}

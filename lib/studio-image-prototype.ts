import { brandColorPattern, brandTypographyFaces, type BrandContext } from './brand-portal'
import { maxFlyerEdge, minFlyerEdge } from './flyer-formats'
import { brandSwatches, logoShareFor, studioPaletteChoices, type StudioRefinement } from './studio-refinement'
import type { PhotoUse } from './student-photos'

export type PrototypeLayoutStyle =
  | 'auto'
  | 'full-photo'
  | 'photo-panel'
  | 'solid-type'
  | 'graphic-vector'
  | 'photo-collage'

export type PrototypeLogoSize = 'smaller' | 'standard' | 'larger'

export type PrototypeFormatId =
  | 'ig-feed'
  | 'story-reel'
  | 'square-ad'
  | 'web-banner'
  | 'display-ad'
  | 'email-header'
  | 'print-letter'
  | 'custom'

export type PrototypeFormatPreset = {
  id: Exclude<PrototypeFormatId, 'custom'>
  label: string
  ratioLabel: string
  width: number
  height: number
  use: PhotoUse
}

export const prototypeFormatPresets: readonly PrototypeFormatPreset[] = [
  { id: 'ig-feed', label: 'Instagram Feed', ratioLabel: '4:5', width: 1080, height: 1350, use: 'social' },
  { id: 'story-reel', label: 'Story / Reel', ratioLabel: '9:16', width: 1080, height: 1920, use: 'social' },
  { id: 'square-ad', label: 'Square Ad', ratioLabel: '1:1', width: 1080, height: 1080, use: 'advertising' },
  { id: 'web-banner', label: 'Website Banner', ratioLabel: '16:9', width: 1600, height: 900, use: 'website' },
  { id: 'display-ad', label: 'Display Ad', ratioLabel: '1.9:1', width: 1200, height: 628, use: 'advertising' },
  { id: 'email-header', label: 'Email Header', ratioLabel: '3:1', width: 1200, height: 400, use: 'website' },
  { id: 'print-letter', label: 'Print Flyer', ratioLabel: '8.5×11', width: 2550, height: 3300, use: 'print' },
] as const

export type PrototypeLayoutOption = {
  id: PrototypeLayoutStyle
  label: string
  maxPhotos: number
  photoHint: string
}

export const prototypeLayoutStyles: readonly PrototypeLayoutOption[] = [
  { id: 'auto', label: 'Auto', maxPhotos: 4, photoHint: 'Optional — add a photo or let Studio choose.' },
  { id: 'full-photo', label: 'Full photo', maxPhotos: 1, photoHint: 'Required — upload or choose 1 photo.' },
  { id: 'photo-panel', label: 'Photo + Panel', maxPhotos: 1, photoHint: 'Required — upload or choose 1 photo.' },
  { id: 'photo-collage', label: 'Photo collage', maxPhotos: 4, photoHint: 'Required — upload or choose 2 to 4 photos.' },
  { id: 'solid-type', label: 'Solid', maxPhotos: 0, photoHint: 'No photo needed — solid brand color with bold type.' },
  { id: 'graphic-vector', label: 'Vector graphic', maxPhotos: 0, photoHint: 'No photo needed — brand shapes and typography.' },
] as const

export const maxCollagePhotos = 4

export type PrototypePhoto = {
  id: string
  url: string
  title: string
  source: 'library' | 'upload'
}

export type PrototypeReference = {
  id: string
  url: string
  title: string
  source: 'upload' | 'past-design'
  layoutStyle?: Exclude<PrototypeLayoutStyle, 'auto'>
}

export type PrototypeBrief = {
  prompt: string
  headline: string
  supportingText: string
  ctaLabel: string
  footerText: string
  formatId: PrototypeFormatId
  customWidth: number
  customHeight: number
  customUse: PhotoUse
  layoutStyle: PrototypeLayoutStyle
  reference: PrototypeReference | null
  photos: PrototypePhoto[]
  paletteKey?: string
  includeLogo: boolean
  logoSize: PrototypeLogoSize
}

export type PrototypeDesignRecord = {
  id: string
  title: string
  dataUrl: string
  width: number
  height: number
  formatLabel: string
  effectiveLayout: Exclude<PrototypeLayoutStyle, 'auto'>
  brief: PrototypeBrief
  approved: boolean
  createdAt: string
}

export function newPrototypeBrief(): PrototypeBrief {
  return {
    prompt: '',
    headline: '',
    supportingText: '',
    ctaLabel: '',
    footerText: '',
    formatId: 'ig-feed',
    customWidth: 1080,
    customHeight: 1350,
    customUse: 'social',
    layoutStyle: 'auto',
    reference: null,
    photos: [],
    paletteKey: undefined,
    includeLogo: true,
    logoSize: 'larger',
  }
}

export function resolvePrototypeFormat(brief: Pick<PrototypeBrief, 'formatId' | 'customWidth' | 'customHeight' | 'customUse'>) {
  if (brief.formatId === 'custom') {
    const valid =
      Number.isInteger(brief.customWidth) &&
      Number.isInteger(brief.customHeight) &&
      brief.customWidth >= minFlyerEdge &&
      brief.customWidth <= maxFlyerEdge &&
      brief.customHeight >= minFlyerEdge &&
      brief.customHeight <= maxFlyerEdge &&
      brief.customWidth * brief.customHeight <= 16_000_000
    if (!valid) return null
    return {
      id: 'custom' as const,
      label: 'Custom',
      width: brief.customWidth,
      height: brief.customHeight,
      use: brief.customUse,
    }
  }
  const match = prototypeFormatPresets.find(preset => preset.id === brief.formatId)
  return match ?? prototypeFormatPresets[0]
}

export function maxPhotosForBrief(brief: Pick<PrototypeBrief, 'layoutStyle' | 'reference'>) {
  if (brief.reference?.layoutStyle === 'photo-collage') return maxCollagePhotos
  if (brief.reference) return maxCollagePhotos
  const option = prototypeLayoutStyles.find(item => item.id === brief.layoutStyle)
  return option ? option.maxPhotos : maxCollagePhotos
}

export function resolveEffectiveLayout(brief: Pick<PrototypeBrief, 'layoutStyle' | 'reference' | 'photos' | 'prompt'>): {
  layout: Exclude<PrototypeLayoutStyle, 'auto'>
  drivenByReference: boolean
} {
  if (brief.reference) {
    if (brief.reference.layoutStyle) {
      return { layout: brief.reference.layoutStyle, drivenByReference: true }
    }
    const inferred: Exclude<PrototypeLayoutStyle, 'auto'> =
      brief.photos.length >= 2 ? 'photo-collage' : brief.photos.length === 1 ? 'photo-panel' : 'graphic-vector'
    return { layout: inferred, drivenByReference: true }
  }
  if (brief.layoutStyle !== 'auto') {
    return { layout: brief.layoutStyle, drivenByReference: false }
  }
  const lower = brief.prompt.toLowerCase()
  if (brief.photos.length >= 2 || /\b(collage|grid|multiple photos|highlight reel|gallery)\b/.test(lower)) {
    return { layout: 'photo-collage', drivenByReference: false }
  }
  if (brief.photos.length === 1) {
    if (/\b(full[- ]?bleed|editorial|cinematic|spotlight|poster|concert|showcase|recital)\b/.test(lower)) {
      return { layout: 'full-photo', drivenByReference: false }
    }
    return { layout: 'photo-panel', drivenByReference: false }
  }
  if (/\b(vector|illustrat|graphic|shape|pattern|wave|modern|playful|camp|festival)\b/.test(lower)) {
    return { layout: 'graphic-vector', drivenByReference: false }
  }
  return { layout: 'solid-type', drivenByReference: false }
}

export function requiredPhotosForBrief(brief: Pick<PrototypeBrief, 'layoutStyle' | 'reference'>): number {
  const effective = brief.reference?.layoutStyle ?? (brief.reference ? 'auto' : brief.layoutStyle)
  if (effective === 'photo-collage') return 2
  if (effective === 'full-photo' || effective === 'photo-panel') return 1
  return 0
}

export function validatePrototypeBrief(brief: PrototypeBrief): string[] {
  const errors: string[] = []
  if (!resolvePrototypeFormat(brief)) {
    errors.push('Choose a valid size between 128 and 4,096 pixels per side.')
  }
  if (!brief.headline.trim() && !brief.prompt.trim()) {
    errors.push('Describe what you are creating or add a headline before generating.')
  }
  const required = requiredPhotosForBrief(brief)
  if (required === 1 && brief.photos.length < 1) {
    errors.push('Upload or choose a photo for this layout.')
  } else if (required >= 2 && brief.photos.length < required) {
    errors.push(`Upload or choose at least ${required} photos for a photo collage.`)
  }
  return errors
}

/**
 * Synthesizes concise on-image copy from a plain-language marketing prompt so admins
 * can start prompt-first and review exact verbatim text before generating artwork.
 */
export function draftCopyFromPrompt(prompt: string): { headline: string; supportingText: string; ctaLabel: string } {
  const cleaned = prompt.replace(/\s+/g, ' ').trim()
  if (!cleaned) {
    return { headline: '', supportingText: '', ctaLabel: '' }
  }
  const sentences = cleaned.split(/(?<=[.!?])\s+/).map(part => part.trim()).filter(Boolean)
  const firstClause = (sentences[0] ?? cleaned)
    .replace(/^(?:promote|announce|create(?:\s+an?)?(?:\s+(?:ad|post|flyer|banner|graphic))?(?:\s+for)?|make(?:\s+an?)?(?:\s+(?:ad|post|flyer|banner|graphic))?(?:\s+for)?|advertise|highlight|share)\s+/i, '')
    .replace(/[.!?]+$/, '')
    .trim()

  const headlineParts = firstClause.split(/[,;—–-]\s+/)
  const rawHeadline = (headlineParts[0] ?? firstClause).trim()
  const headline = (rawHeadline.length > 52 ? rawHeadline.slice(0, 52).replace(/\s+\S*$/, '') : rawHeadline)
    .replace(/^(our|the|a|an)\s+/i, '')
    .trim()
  const formattedHeadline = headline
    ? headline[0].toUpperCase() + headline.slice(1)
    : 'Now Enrolling'

  const restFromFirst = headlineParts.slice(1).join(' · ').trim()
  const restSentences = sentences.slice(1).join(' ').trim()
  const combinedSupport = [restFromFirst, restSentences].filter(Boolean).join('. ').trim()
  const supportingText = (combinedSupport || firstClause).slice(0, 180)

  const lower = cleaned.toLowerCase()
  const ctaLabel =
    /\b(ticket|concert|recital|showcase|show)\b/.test(lower) ? 'Reserve your seats' :
    /\b(camp|workshop|clinic|open house)\b/.test(lower) ? 'Save your spot' :
    /\b(trial|free|intro|first lesson)\b/.test(lower) ? 'Book a free trial' :
    /\b(off|discount|save|early bird|promo|offer)\b/.test(lower) ? 'Claim the offer' :
    /\b(enroll|register|sign up|registration|spot|spots)\b/.test(lower) ? 'Enroll today' :
    /\b(closed|closure|holiday|reminder|schedule)\b/.test(lower) ? '' :
    'Learn more'

  return {
    headline: formattedHeadline.slice(0, 100),
    supportingText: supportingText === formattedHeadline ? '' : supportingText,
    ctaLabel,
  }
}

const commonFixes: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bplz\b|\bpls\b/gi, ''],
  [/\bu\b/gi, 'you'],
  [/\bur\b/gi, 'your'],
  [/\bw\//gi, 'with '],
  [/\bb\/c\b/gi, 'because'],
  [/\bthru\b/gi, 'through'],
  [/\bguitr\b/gi, 'guitar'],
  [/\blesons?\b/gi, 'lessons'],
  [/\bclasess?\b|\bclases\b/gi, 'classes'],
  [/\bbegineers?\b|\bbeginers?\b/gi, 'beginners'],
  [/\bregistr\b|\bregistraion\b/gi, 'register'],
  [/\benrol\b/gi, 'enroll'],
  [/\bavailble\b|\bavalable\b/gi, 'available'],
  [/\bschedul\b|\bscheduel\b/gi, 'schedule'],
  [/\bsignup\b/gi, 'sign up'],
  [/\bdiscout\b|\bdiscont\b/gi, 'discount'],
  [/\bsumer\b/gi, 'summer'],
  [/\bspringg\b/gi, 'spring'],
  [/\brecitl\b|\brecitle\b/gi, 'recital'],
  [/\bwe\s+doing\b/gi, 'join our'],
  [/\bwe\s+having\b/gi, 'join us for'],
  [/\bcome\s+check\s+it\s+out\b/gi, 'visit the studio'],
  [/\bdont\b/gi, "don't"],
  [/\bcant\b/gi, "can't"],
  [/\bwont\b/gi, "won't"],
  [/\bits\s+free\b/gi, 'free'],
]

function normalizeCopyFragment(raw: string): string {
  let value = raw
    .replace(/[—–]+/g, ', ')
    .replace(/!+/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
  if (!value) return ''

  // Strip conversational prompt prefixes if the user typed casual instructions.
  value = value
    .replace(/^(?:hey(?:\s+everyone|\s+all)?[,.\s]+|hi[,.\s]+)?(?:i\s+want\s+to\s+|we\s+want\s+to\s+|need\s+to\s+|can\s+you\s+)?(?:make|create|design|build|write|post|promote|announce|advertise)\s+(?:an?\s+)?(?:ad|post|flyer|banner|graphic|image|poster)?\s*(?:for|about|saying)?\s*/i, '')
    .trim()

  const letters = value.replace(/[^a-zA-Z]/g, '')
  const mostlyUpper = letters.length >= 4 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.78
  if (mostlyUpper) {
    value = value.toLowerCase()
  }

  for (const [pattern, replacement] of commonFixes) {
    value = value.replace(pattern, replacement)
  }

  value = value
    .replace(/\s+([,.;:?])/g, '$1')
    .replace(/,\s*,+/g, ',')
    .replace(/\.\s*\.+/g, '.')
    .replace(/\s+/g, ' ')
    .trim()

  value = value.replace(/(^|[.!?]\s+)([a-z])/g, (_, prefix: string, char: string) => `${prefix}${char.toUpperCase()}`)
  value = value.replace(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|memorial day|labor day|thanksgiving|christmas)\b/gi, word =>
    word.replace(/\b[a-z]/g, ch => ch.toUpperCase()),
  )
  return value.trim()
}

function inferCtaFromText(text: string): string {
  const lower = text.toLowerCase()
  if (/\b(closed|closure|holiday|no classes|reminder)\b/.test(lower)) return ''
  if (/\b(ticket|concert|recital|showcase|show)\b/.test(lower)) return 'Reserve your seats'
  if (/\b(camp|workshop|clinic|open house)\b/.test(lower)) return 'Save your spot'
  if (/\b(trial|free|intro|first lesson)\b/.test(lower)) return 'Book a free trial'
  if (/\b(off|discount|save|early bird|promo|offer|\$\d+)\b/.test(lower)) return 'Claim the offer'
  if (/\b(enroll|register|sign up|registration|spots?|lessons?|classes?)\b/.test(lower)) return 'Enroll today'
  return 'Learn more'
}

/**
 * Cleans rough or broken user copy into concise, sentence-case marketing copy
 * without inventing facts, dates, or prices. Used offline and as a fallback when
 * the live brand-voice polish endpoint is unavailable.
 */
export function polishMarketingCopy(input: {
  prompt?: string
  headline: string
  supportingText: string
  ctaLabel: string
}): { headline: string; supportingText: string; ctaLabel: string; changed: boolean } {
  const rawHeadline = input.headline.trim()
  const rawSupport = input.supportingText.trim()
  const rawCta = input.ctaLabel.trim()
  const rawPrompt = (input.prompt ?? '').trim()

  if (!rawHeadline && !rawSupport && rawPrompt) {
    const cleanedPrompt = normalizeCopyFragment(rawPrompt)
    const drafted = draftCopyFromPrompt(cleanedPrompt)
    const headline = normalizeCopyFragment(drafted.headline).replace(/[.]+$/, '').slice(0, 100)
    const supportingText = normalizeCopyFragment(drafted.supportingText).slice(0, 240)
    const ctaLabel = drafted.ctaLabel ? normalizeCopyFragment(drafted.ctaLabel).replace(/[.]+$/, '').slice(0, 140) : ''
    return {
      headline,
      supportingText,
      ctaLabel,
      changed: headline !== rawHeadline || supportingText !== rawSupport || ctaLabel !== rawCta,
    }
  }

  let headline = normalizeCopyFragment(rawHeadline).replace(/[.]+$/, '')
  let supportingText = normalizeCopyFragment(rawSupport)
  let ctaLabel = normalizeCopyFragment(rawCta).replace(/[.]+$/, '')

  // If the user typed a whole paragraph into Headline, split the punchy lead into Headline
  // and move the extra details into Supporting text.
  if (headline.length > 56) {
    const split = headline.split(/(?:\.\s+|,\s+|\s+-\s+)/)
    if (split.length > 1 && split[0].trim().length >= 8) {
      const lead = split[0].trim().replace(/[.]+$/, '')
      const overflow = split.slice(1).join('. ').trim()
      headline = lead
      supportingText = supportingText ? `${overflow}. ${supportingText}` : overflow
    }
  }

  if (!headline && supportingText) {
    const drafted = draftCopyFromPrompt(supportingText)
    headline = normalizeCopyFragment(drafted.headline).replace(/[.]+$/, '')
    if (drafted.supportingText && drafted.supportingText !== headline) {
      supportingText = normalizeCopyFragment(drafted.supportingText)
    }
  }

  if (supportingText && !/[.?]$/.test(supportingText) && supportingText.split(/\s+/).length >= 5) {
    supportingText = `${supportingText}.`
  }

  if (!ctaLabel) {
    ctaLabel = inferCtaFromText(`${headline} ${supportingText} ${rawPrompt}`)
  }

  const finalHeadline = headline.slice(0, 100)
  const finalSupport = supportingText.slice(0, 240)
  const finalCta = ctaLabel.slice(0, 140)

  return {
    headline: finalHeadline,
    supportingText: finalSupport,
    ctaLabel: finalCta,
    changed: finalHeadline !== rawHeadline || finalSupport !== rawSupport || finalCta !== rawCta,
  }
}

export type ResolvedBrandPalette = {
  name: string
  dominant: string
  secondary: string
  accent: string
  inkOnDominant: string
  inkOnSecondary: string
  inkOnAccent: string
  headingFont: string
  bodyFont: string
}

const neutralFallbackPalette = {
  primary: '#1E293B',
  secondary: '#F8FAFC',
  accent: '#0284C7',
}

function hexLuminance(hex: string) {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return 0.5
  const channel = (offset: number) => {
    const value = parseInt(clean.slice(offset, offset + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
}

export function contrastInk(hex: string) {
  return hexLuminance(hex) > 0.42 ? '#111827' : '#FFFFFF'
}

function contrastRatio(a: string, b: string) {
  const x = hexLuminance(a), y = hexLuminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

export type ImageCombination = { key: string; name: string; background: string; text: string; accent: string; buttonText: string }

/** Build light, dark and signature treatments within each saved school palette. */
export function imageCombinations(brand?: BrandContext): ImageCombination[] {
  if (!brand) return []
  const seen = new Set<string>()
  const combinations: ImageCombination[] = []
  function add(name: string, values: string[], dominant?: string, highlight?: string) {
    const colors = [...new Set(values.map(value => value.toUpperCase()))]
    if (colors.length < 2) return
    const sorted = [...colors].sort((a, b) => hexLuminance(a) - hexLuminance(b))
    const readable = (ground: string) => {
      const best = [...colors].sort((a, b) => contrastRatio(b, ground) - contrastRatio(a, ground))[0]
      if (contrastRatio(best, ground) >= 4.5) return best
      return contrastRatio('#FFFFFF', ground) >= 4.5 ? '#FFFFFF' : '#000000'
    }
    const signature = dominant?.toUpperCase() || colors[0]
    const backgrounds = new Set([signature, sorted[0], sorted[sorted.length - 1]])
    for (const background of backgrounds) {
      if (!colors.includes(background)) continue
      const text = readable(background)
      const accent = [highlight?.toUpperCase(), ...colors].find(color =>
        color && colors.includes(color) && color !== text && contrastRatio(color, background) >= 3)
        ?? colors.find(color => color !== background && contrastRatio(color, background) >= 3)
      if (!accent) continue
      const id = JSON.stringify([background, text, accent])
      if (seen.has(id)) continue
      seen.add(id)
      const tone = background === sorted[0] ? 'Dark' : background === sorted[sorted.length - 1] ? 'Light' : 'Signature'
      combinations.push({ key: JSON.stringify([name, background, text, accent]), name: `${name} · ${tone}`,
        background, text, accent, buttonText: readable(accent) })
    }
  }
  for (const option of studioPaletteChoices(brand)) {
    const role = (key: string) => option.roles?.find(item => item.key === key)?.color
    add(option.name, option.colors, role('dominant'), role('accent'))
  }
  add('Brand', brandSwatches(brand).map(item => item.hex), brand.design.primaryColor, brand.design.accentColor)
  return combinations
}

export function resolveBrandPalette(brand?: BrandContext, paletteKey?: string): ResolvedBrandPalette {
  const combination = imageCombinations(brand).find(item => item.key === paletteKey)
  const choices = studioPaletteChoices(brand)
  const chosen = paletteKey ? choices.find(option => option.key === paletteKey) : undefined
  const faces = brand ? brandTypographyFaces(brand.design) : { expressive: '', serious: '', body: '' }

  const valid = (value?: string) => (value && brandColorPattern.test(value) ? value.toUpperCase() : '')

  const dominant = combination?.background || valid(chosen?.colors[0]) || valid(brand?.design.primaryColor) || neutralFallbackPalette.primary
  let secondary = combination?.text || valid(chosen?.colors[1]) || valid(brand?.design.secondaryColor) || neutralFallbackPalette.secondary
  let accent = combination?.accent || valid(chosen?.colors[2]) || valid(brand?.design.accentColor) || neutralFallbackPalette.accent

  if (dominant === secondary) {
    secondary = hexLuminance(dominant) > 0.5 ? '#111827' : '#F8FAFC'
  }
  if (accent === dominant) {
    accent = valid(chosen?.colors[3]) || (hexLuminance(dominant) > 0.5 ? '#111827' : '#F59E0B')
  }

  return {
    name: combination?.name ?? chosen?.name ?? 'School brand',
    dominant,
    secondary,
    accent,
    inkOnDominant: combination?.text ?? contrastInk(dominant),
    inkOnSecondary: contrastInk(secondary),
    inkOnAccent: combination?.buttonText ?? contrastInk(accent),
    headingFont: faces.expressive || faces.serious || 'sans-serif',
    bodyFont: faces.body || 'sans-serif',
  }
}

export function briefSnapshotKey(brief: PrototypeBrief) {
  return JSON.stringify({
    prompt: brief.prompt.trim(),
    headline: brief.headline.trim(),
    supportingText: brief.supportingText.trim(),
    ctaLabel: brief.ctaLabel.trim(),
    footerText: brief.footerText.trim(),
    formatId: brief.formatId,
    customWidth: brief.customWidth,
    customHeight: brief.customHeight,
    layoutStyle: brief.layoutStyle,
    referenceId: brief.reference?.id ?? null,
    photos: brief.photos.map(photo => photo.id),
    paletteKey: brief.paletteKey ?? null,
    includeLogo: brief.includeLogo,
    logoSize: brief.logoSize,
  })
}

async function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  if (!src) return null
  return new Promise(resolve => {
    const img = new Image()
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function drawCoverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight)
  const boxRatio = w / Math.max(1, h)
  let sx = 0
  let sy = 0
  let sw = img.naturalWidth
  let sh = img.naturalHeight
  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio
    sx = (img.naturalWidth - sw) / 2
  } else {
    sh = img.naturalWidth / boxRatio
    sy = (img.naturalHeight - sh) / 2
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)
}

function drawPlaceholderPhoto(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: ResolvedBrandPalette,
  index: number,
) {
  const grad = ctx.createLinearGradient(x, y, x + w, y + h)
  if (index % 2 === 0) {
    grad.addColorStop(0, palette.dominant)
    grad.addColorStop(1, palette.accent)
  } else {
    grad.addColorStop(0, palette.accent)
    grad.addColorStop(1, palette.dominant)
  }
  ctx.fillStyle = grad
  ctx.fillRect(x, y, w, h)

  ctx.save()
  ctx.globalAlpha = 0.16
  ctx.fillStyle = '#FFFFFF'
  const r = Math.min(w, h) * 0.28
  ctx.beginPath()
  ctx.arc(x + w * 0.72, y + h * 0.34, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(x + w * 0.28, y + h * 0.76, r * 0.7, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const lines: string[] = []
  let current = words[0]
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else {
      lines.push(current)
      current = words[i]
      if (lines.length === maxLines - 1) {
        const remaining = words.slice(i).join(' ')
        let clipped = remaining
        while (clipped.length > 3 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1).trimEnd()
        }
        lines.push(clipped === remaining ? remaining : `${clipped}…`)
        return lines
      }
    }
  }
  lines.push(current)
  return lines
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

/**
 * Renders a brand-aware preview canvas for the prototype with zero external API calls.
 * Respects aspect ratio, active school palette, typography, logo reserve, layout style,
 * up to 4 collage photos, and refinement modifiers.
 */
export async function renderPrototypeArtwork(options: {
  brief: PrototypeBrief
  brand?: BrandContext
  refinement?: StudioRefinement
  variant?: number
}): Promise<{
  dataUrl: string
  width: number
  height: number
  effectiveLayout: Exclude<PrototypeLayoutStyle, 'auto'>
  missingPhotoCount: number
}> {
  const { brief, brand, refinement, variant = 0 } = options
  const format = resolvePrototypeFormat(brief) ?? prototypeFormatPresets[0]
  const scale = 1200 / Math.max(format.width, format.height)
  const w = Math.max(320, Math.round(format.width * scale))
  const h = Math.max(240, Math.round(format.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas preview is unavailable.')

  const palette = resolveBrandPalette(brand, brief.paletteKey)
  const { layout } = resolveEffectiveLayout(brief)
  const active = refinement?.active ?? []
  const playful = active.includes('More playful')
  const serious = active.includes('More serious')
  const moreContrast = active.includes('More contrast')
  const softerContrast = active.includes('Softer contrast')
  const headlineScale = active.includes('Larger headline') ? 1.18 : active.includes('Smaller headline') ? 0.85 : 1
  const padFactor = active.includes('Roomier') ? 1.24 : active.includes('Tighter') ? 0.82 : 1

  const margin = Math.round(Math.min(w, h) * 0.068 * padFactor)
  const logoShare = logoShareFor(brief.logoSize)
  const logoScale = brief.logoSize === 'smaller' ? 0.68 : 1
  const logoZoneWidth = Math.round(w * logoShare)
  const logoZoneHeight = Math.round(Math.min(h * 0.14, logoZoneWidth * 0.42))
  const topSafeY = brief.includeLogo ? margin + logoZoneHeight + Math.round(margin * 0.45) : margin

  const requestedPhotos = brief.photos.slice(0, maxCollagePhotos)
  const loadedPhotos = (await Promise.all(requestedPhotos.map(photo => loadImageSafe(photo.url))))
    .filter((img): img is HTMLImageElement => img !== null)
  const missingPhotoCount = requestedPhotos.length - loadedPhotos.length

  const headlineText = (brief.headline.trim() || draftCopyFromPrompt(brief.prompt).headline || 'Your Headline').trim()
  const supportText = brief.supportingText.trim()
  const ctaText = brief.ctaLabel.trim()
  const footerText = brief.footerText.trim()

  const headlineFontFamily = `"${palette.headingFont}", system-ui, sans-serif`
  const bodyFontFamily = `"${palette.bodyFont}", system-ui, sans-serif`
  const isWide = w / h > 1.35

  const useInverted = variant % 2 === 1 && (layout === 'solid-type' || layout === 'graphic-vector')
  const bg = useInverted ? palette.secondary : palette.dominant
  const fg = useInverted ? palette.inkOnSecondary : palette.inkOnDominant
  const accent = palette.accent

  let logoBackdropHex = bg

  if (layout === 'full-photo') {
    if (loadedPhotos[0]) {
      drawCoverImage(ctx, loadedPhotos[0], 0, 0, w, h)
    } else {
      drawPlaceholderPhoto(ctx, 0, 0, w, h, palette, variant)
    }
    const scrim = ctx.createLinearGradient(0, 0, 0, h)
    const topAlpha = moreContrast ? 0.62 : softerContrast ? 0.25 : 0.42
    const bottomAlpha = moreContrast ? 0.88 : softerContrast ? 0.58 : 0.76
    scrim.addColorStop(0, `rgba(12, 14, 18, ${topAlpha})`)
    scrim.addColorStop(0.45, `rgba(12, 14, 18, ${topAlpha * 0.45})`)
    scrim.addColorStop(1, `rgba(12, 14, 18, ${bottomAlpha})`)
    ctx.fillStyle = scrim
    ctx.fillRect(0, 0, w, h)
    logoBackdropHex = '#111827'

    drawTextStack(ctx, {
      x: margin,
      y: Math.max(topSafeY, Math.round(h * (isWide ? 0.34 : 0.52))),
      maxWidth: w - margin * 2,
      maxHeight: h - margin - Math.max(topSafeY, Math.round(h * (isWide ? 0.34 : 0.52))),
      headline: headlineText,
      supporting: supportText,
      cta: ctaText,
      footer: footerText,
      ink: '#FFFFFF',
      accent,
      accentInk: palette.inkOnAccent,
      headingFont: headlineFontFamily,
      bodyFont: bodyFontFamily,
      headlineScale,
      playful,
      serious,
      alignBottom: true,
    })
  } else if (layout === 'photo-panel') {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    logoBackdropHex = bg

    if (isWide) {
      const splitX = Math.round(w * 0.54)
      ctx.save()
      drawRoundedRect(ctx, splitX + margin * 0.3, margin, w - splitX - margin * 1.3, h - margin * 2, playful ? 24 : serious ? 4 : 14)
      ctx.clip()
      if (loadedPhotos[0]) drawCoverImage(ctx, loadedPhotos[0], splitX + margin * 0.3, margin, w - splitX - margin * 1.3, h - margin * 2)
      else drawPlaceholderPhoto(ctx, splitX + margin * 0.3, margin, w - splitX - margin * 1.3, h - margin * 2, palette, variant)
      ctx.restore()

      drawTextStack(ctx, {
        x: margin,
        y: topSafeY,
        maxWidth: splitX - margin * 1.2,
        maxHeight: h - topSafeY - margin,
        headline: headlineText,
        supporting: supportText,
        cta: ctaText,
        footer: footerText,
        ink: fg,
        accent,
        accentInk: palette.inkOnAccent,
        headingFont: headlineFontFamily,
        bodyFont: bodyFontFamily,
        headlineScale: headlineScale * 0.9,
        playful,
        serious,
      })
    } else {
      const panelHeight = Math.round(h * 0.48)
      const photoY = panelHeight
      const photoH = h - photoY
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, photoY, w, photoH)
      ctx.clip()
      if (loadedPhotos[0]) drawCoverImage(ctx, loadedPhotos[0], 0, photoY, w, photoH)
      else drawPlaceholderPhoto(ctx, 0, photoY, w, photoH, palette, variant)
      ctx.restore()

      ctx.fillStyle = accent
      ctx.fillRect(0, photoY - 6, w, 6)

      drawTextStack(ctx, {
        x: margin,
        y: topSafeY,
        maxWidth: w - margin * 2,
        maxHeight: panelHeight - topSafeY - margin * 0.7,
        headline: headlineText,
        supporting: supportText,
        cta: ctaText,
        footer: footerText,
        ink: fg,
        accent,
        accentInk: palette.inkOnAccent,
        headingFont: headlineFontFamily,
        bodyFont: bodyFontFamily,
        headlineScale,
        playful,
        serious,
      })
    }
  } else if (layout === 'photo-collage') {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    logoBackdropHex = bg

    const gap = Math.round(Math.min(w, h) * 0.018)
    const count = Math.max(2, Math.min(maxCollagePhotos, loadedPhotos.length || 3))

    if (isWide) {
      const textW = Math.round(w * 0.44)
      const gridX = textW + margin * 0.4
      const gridY = margin
      const gridW = w - gridX - margin
      const gridH = h - margin * 2
      drawCollageGrid(ctx, loadedPhotos, count, gridX, gridY, gridW, gridH, gap, palette, playful ? 20 : serious ? 4 : 12)
      drawTextStack(ctx, {
        x: margin,
        y: topSafeY,
        maxWidth: textW - margin * 1.2,
        maxHeight: h - topSafeY - margin,
        headline: headlineText,
        supporting: supportText,
        cta: ctaText,
        footer: footerText,
        ink: fg,
        accent,
        accentInk: palette.inkOnAccent,
        headingFont: headlineFontFamily,
        bodyFont: bodyFontFamily,
        headlineScale: headlineScale * 0.88,
        playful,
        serious,
      })
    } else {
      const headerH = Math.round(h * 0.42)
      const gridY = headerH
      const gridH = h - gridY - margin
      drawCollageGrid(ctx, loadedPhotos, count, margin, gridY, w - margin * 2, gridH, gap, palette, playful ? 20 : serious ? 4 : 12)
      drawTextStack(ctx, {
        x: margin,
        y: topSafeY,
        maxWidth: w - margin * 2,
        maxHeight: headerH - topSafeY - margin * 0.5,
        headline: headlineText,
        supporting: supportText,
        cta: ctaText,
        footer: footerText,
        ink: fg,
        accent,
        accentInk: palette.inkOnAccent,
        headingFont: headlineFontFamily,
        bodyFont: bodyFontFamily,
        headlineScale: headlineScale * 0.94,
        playful,
        serious,
      })
    }
  } else if (layout === 'graphic-vector') {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    logoBackdropHex = bg

    // Layered geometric brand shapes (brand-agnostic, driven purely by active palette)
    ctx.save()
    ctx.fillStyle = accent
    ctx.globalAlpha = moreContrast ? 0.92 : softerContrast ? 0.45 : 0.82
    if (playful) {
      ctx.beginPath()
      ctx.arc(w * 0.88, h * 0.22, Math.min(w, h) * 0.28, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = palette.secondary
      ctx.globalAlpha = 0.24
      ctx.beginPath()
      ctx.arc(w * 0.82, h * 0.78, Math.min(w, h) * 0.34, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.moveTo(w * 0.62, 0)
      ctx.lineTo(w, 0)
      ctx.lineTo(w, h * 0.56)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = palette.secondary
      ctx.globalAlpha = 0.16
      for (let bar = 0; bar < 5; bar += 1) {
        const bw = Math.round(w * 0.032)
        const bh = Math.round(h * (0.14 + ((bar + variant) % 3) * 0.09))
        drawRoundedRect(ctx, w - margin - (bar + 1) * (bw * 1.45), h - margin - bh, bw, bh, bw / 2)
        ctx.fill()
      }
    }
    ctx.restore()

    drawTextStack(ctx, {
      x: margin,
      y: topSafeY + Math.round(h * 0.04),
      maxWidth: w - margin * (isWide ? 4.5 : 2.2),
      maxHeight: h - topSafeY - margin * 1.5,
      headline: headlineText,
      supporting: supportText,
      cta: ctaText,
      footer: footerText,
      ink: fg,
      accent,
      accentInk: palette.inkOnAccent,
      headingFont: headlineFontFamily,
      bodyFont: bodyFontFamily,
      headlineScale: headlineScale * 1.06,
      playful,
      serious,
    })
  } else {
    // Bold type / Solid
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    logoBackdropHex = bg

    // Subtle framing rule in brand accent
    ctx.fillStyle = accent
    ctx.fillRect(margin, topSafeY, Math.round(w * 0.12), Math.max(5, Math.round(Math.min(w, h) * 0.008)))

    drawTextStack(ctx, {
      x: margin,
      y: topSafeY + Math.round(margin * 0.55),
      maxWidth: w - margin * 2,
      maxHeight: h - topSafeY - margin * 1.6,
      headline: headlineText,
      supporting: supportText,
      cta: ctaText,
      footer: footerText,
      ink: fg,
      accent,
      accentInk: palette.inkOnAccent,
      headingFont: headlineFontFamily,
      bodyFont: bodyFontFamily,
      headlineScale: headlineScale * 1.14,
      playful,
      serious,
    })
  }

  // Deterministic official logo placement in the reserved top-left zone
  if (brief.includeLogo) {
    const darkGround = hexLuminance(logoBackdropHex) < 0.45
    const preferredLogo = darkGround
      ? brand?.logos.onDark || brand?.logos.onWhite
      : brand?.logos.onWhite || brand?.logos.onDark
    const logoImg = preferredLogo ? await loadImageSafe(preferredLogo) : null
    const drawW = Math.round(logoZoneWidth * logoScale)
    const drawH = Math.round(logoZoneHeight * logoScale)
    if (logoImg) {
      const ratio = logoImg.naturalWidth / Math.max(1, logoImg.naturalHeight)
      let rw = drawW
      let rh = rw / ratio
      if (rh > drawH) {
        rh = drawH
        rw = rh * ratio
      }
      ctx.drawImage(logoImg, margin, margin, rw, rh)
    } else {
      // Brand-agnostic geometric monogram placeholder when a tenant has not uploaded a logo file yet
      ctx.save()
      ctx.fillStyle = darkGround ? 'rgba(255,255,255,0.92)' : 'rgba(17,24,39,0.9)'
      ctx.font = `700 ${Math.max(14, Math.round(drawH * 0.42))}px ${headlineFontFamily}`
      ctx.textBaseline = 'middle'
      ctx.fillText('SCHOOL LOGO', margin, margin + drawH * 0.42)
      ctx.restore()
    }
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: format.width,
    height: format.height,
    effectiveLayout: layout,
    missingPhotoCount,
  }
}

function drawCollageGrid(
  ctx: CanvasRenderingContext2D,
  photos: HTMLImageElement[],
  count: number,
  x: number,
  y: number,
  w: number,
  h: number,
  gap: number,
  palette: ResolvedBrandPalette,
  cornerRadius: number,
) {
  const slots: Array<{ x: number; y: number; w: number; h: number }> = []
  if (count === 2) {
    const halfW = (w - gap) / 2
    slots.push({ x, y, w: halfW, h }, { x: x + halfW + gap, y, w: halfW, h })
  } else if (count === 3) {
    const leftW = w * 0.56 - gap / 2
    const rightW = w - leftW - gap
    const halfH = (h - gap) / 2
    slots.push(
      { x, y, w: leftW, h },
      { x: x + leftW + gap, y, w: rightW, h: halfH },
      { x: x + leftW + gap, y: y + halfH + gap, w: rightW, h: halfH },
    )
  } else {
    const halfW = (w - gap) / 2
    const halfH = (h - gap) / 2
    slots.push(
      { x, y, w: halfW, h: halfH },
      { x: x + halfW + gap, y, w: halfW, h: halfH },
      { x, y: y + halfH + gap, w: halfW, h: halfH },
      { x: x + halfW + gap, y: y + halfH + gap, w: halfW, h: halfH },
    )
  }

  slots.forEach((slot, index) => {
    ctx.save()
    drawRoundedRect(ctx, slot.x, slot.y, slot.w, slot.h, cornerRadius)
    ctx.clip()
    const photo = photos[index]
    if (photo) drawCoverImage(ctx, photo, slot.x, slot.y, slot.w, slot.h)
    else drawPlaceholderPhoto(ctx, slot.x, slot.y, slot.w, slot.h, palette, index)
    ctx.restore()
  })
}

function drawTextStack(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number
    y: number
    maxWidth: number
    maxHeight: number
    headline: string
    supporting: string
    cta: string
    footer: string
    ink: string
    accent: string
    accentInk: string
    headingFont: string
    bodyFont: string
    headlineScale: number
    playful: boolean
    serious: boolean
    alignBottom?: boolean
  },
) {
  const base = Math.min(opts.maxWidth, opts.maxHeight)
  const headlineSize = Math.max(22, Math.min(86, Math.round(base * 0.135 * opts.headlineScale)))
  const bodySize = Math.max(15, Math.min(34, Math.round(headlineSize * 0.44)))
  const ctaSize = Math.max(14, Math.min(28, Math.round(bodySize * 0.92)))
  const footerSize = Math.max(12, Math.min(22, Math.round(bodySize * 0.78)))

  ctx.save()
  ctx.textBaseline = 'top'
  ctx.font = `${opts.serious ? 700 : 800} ${headlineSize}px ${opts.headingFont}`
  const headlineLines = wrapLines(ctx, opts.headline, opts.maxWidth, 3)
  const headlineHeight = headlineLines.length * headlineSize * 1.06

  ctx.font = `400 ${bodySize}px ${opts.bodyFont}`
  const supportLines = opts.supporting ? wrapLines(ctx, opts.supporting, opts.maxWidth, 3) : []
  const supportHeight = supportLines.length ? supportLines.length * bodySize * 1.32 + Math.round(bodySize * 0.65) : 0

  const ctaHeight = opts.cta ? Math.round(ctaSize * 2.2) + Math.round(bodySize * 0.85) : 0
  const footerHeight = opts.footer ? footerSize * 1.4 + Math.round(bodySize * 0.6) : 0
  const totalHeight = headlineHeight + supportHeight + ctaHeight + footerHeight

  let cursorY = opts.alignBottom
    ? Math.max(opts.y, opts.y + opts.maxHeight - totalHeight)
    : opts.y

  // Headline
  ctx.fillStyle = opts.ink
  ctx.font = `${opts.serious ? 700 : 800} ${headlineSize}px ${opts.headingFont}`
  for (const line of headlineLines) {
    ctx.fillText(line, opts.x, cursorY)
    cursorY += Math.round(headlineSize * 1.06)
  }

  // Supporting text
  if (supportLines.length) {
    cursorY += Math.round(bodySize * 0.55)
    ctx.fillStyle = opts.ink
    ctx.globalAlpha = 0.88
    ctx.font = `400 ${bodySize}px ${opts.bodyFont}`
    for (const line of supportLines) {
      ctx.fillText(line, opts.x, cursorY)
      cursorY += Math.round(bodySize * 1.32)
    }
    ctx.globalAlpha = 1
  }

  // CTA button/band
  if (opts.cta) {
    cursorY += Math.round(bodySize * 0.85)
    ctx.font = `700 ${ctaSize}px ${opts.bodyFont}`
    const textW = ctx.measureText(opts.cta).width
    const padX = Math.round(ctaSize * 1.1)
    const boxH = Math.round(ctaSize * 2.15)
    const boxW = Math.min(opts.maxWidth, textW + padX * 2)
    ctx.fillStyle = opts.accent
    drawRoundedRect(ctx, opts.x, cursorY, boxW, boxH, opts.playful ? boxH / 2 : opts.serious ? 4 : 10)
    ctx.fill()
    ctx.fillStyle = opts.accentInk
    ctx.textBaseline = 'middle'
    ctx.fillText(opts.cta, opts.x + padX, cursorY + boxH / 2)
    ctx.textBaseline = 'top'
    cursorY += boxH
  }

  // Footer
  if (opts.footer) {
    cursorY += Math.round(bodySize * 0.65)
    ctx.fillStyle = opts.ink
    ctx.globalAlpha = 0.72
    ctx.font = `500 ${footerSize}px ${opts.bodyFont}`
    ctx.fillText(opts.footer, opts.x, cursorY)
    ctx.globalAlpha = 1
  }

  ctx.restore()
}

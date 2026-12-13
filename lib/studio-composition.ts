import { brandColorPattern, type BrandContext } from './brand-portal'
import { colors } from './tokens'
import { eventThemes, type StudioDraft } from './content-studio'
import { defaultFlyerDirection, flyerDirectionOptions, flyerTypeControls, type FlyerDirection, type FlyerTypography } from './flyer-direction'

const properties: Record<string, Record<string, unknown>> = {
  designId: { type: ['string', 'null'], enum: [...eventThemes.map(theme => theme.id), null] },
  imageLayout: { type: ['string', 'null'], enum: ['separate', 'overlay', null] },
  flyerHeadline: { type: ['string', 'null'], maxLength: 100 },
  flyerSupportingText: { type: ['string', 'null'], maxLength: 240 },
  flyerBackgroundColor: { type: ['string', 'null'], pattern: '^#[0-9A-Fa-f]{6}$' },
  flyerAccentColor: { type: ['string', 'null'], pattern: '^#[0-9A-Fa-f]{6}$' },
  flyerPhotoX: { type: ['integer', 'null'], minimum: 0, maximum: 100 },
  flyerPhotoY: { type: ['integer', 'null'], minimum: 0, maximum: 100 },
  flyerStyle: { type: ['integer', 'null'], minimum: 0, maximum: 100 },
  // Share of the artwork given to the photo, so the layout can follow the picture.
  flyerPhotoShare: { type: ['integer', 'null'], minimum: 25, maximum: 65 },
  // An instruction for the photo, not a design setting: it never lands on the draft.
  photoChange: { type: ['string', 'null'], maxLength: 400 },
  ...Object.fromEntries(Object.entries(flyerDirectionOptions).map(([key, options]) =>
    [key, { type: ['string', 'null'], enum: [...options, null] }])),
  ...Object.fromEntries(Object.entries(flyerTypeControls).map(([key, { min, max }]) =>
    [key, { type: ['integer', 'null'], minimum: min, maximum: max }])),
}

export const compositionSchema = { name: 'studio_composition', strict: true, schema: {
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
} }

/** A narrow allowlist: model output can never change identity, photos, permissions or publishing. */
export function parseComposition(value: unknown): Record<string, string | number | null> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid composition')
  const input = value as Record<string, unknown>
  if (Object.keys(input).some(key => !properties[key])) throw new Error('Invalid composition field')
  const result: Record<string, string | number | null> = {}
  for (const [key, rule] of Object.entries(properties)) {
    const entry = input[key]
    if (entry === null) { result[key] = null; continue }
    const allowed = rule.enum as unknown[] | undefined
    if (allowed && !allowed.includes(entry)) throw new Error('Invalid composition choice')
    const types = rule.type as string[]
    if (types.includes('integer')) {
      if (typeof entry !== 'number' || !Number.isInteger(entry) || entry < Number(rule.minimum) || entry > Number(rule.maximum)) throw new Error('Invalid composition number')
    } else if (typeof entry !== 'string' || (rule.maxLength && entry.length > Number(rule.maxLength)) ||
      (rule.pattern && !brandColorPattern.test(entry))) throw new Error('Invalid composition text')
    result[key] = entry as string | number
  }
  return result
}

export function compositionState(draft: StudioDraft) {
  return Object.fromEntries(Object.keys(properties).map(key => [key,
    draft.flyerDirection?.[key as keyof NonNullable<StudioDraft['flyerDirection']>] ??
    draft.flyerTypography?.[key as keyof NonNullable<StudioDraft['flyerTypography']>] ??
    draft[key as keyof StudioDraft] ?? null]))
}

/** Keys the model returns as instructions rather than design settings. */
export const compositionInstructions = ['photoChange'] as const

export function compositionChanges(value: unknown, draft: StudioDraft): Partial<StudioDraft> {
  const parsed = parseComposition(value)
  const changes: Record<string, unknown> = {}
  const direction = { ...(draft.flyerDirection ?? defaultFlyerDirection) }
  const typography = { ...draft.flyerTypography }
  for (const [key, entry] of Object.entries(parsed)) {
    if (entry === null || (compositionInstructions as readonly string[]).includes(key)) continue
    if (key in flyerDirectionOptions) Object.assign(direction, { [key]: entry })
    else if (key in flyerTypeControls) Object.assign(typography, { [key]: entry })
    else changes[key] = entry
  }
  if (Object.keys(direction).length) changes.flyerDirection = direction
  if (Object.keys(typography).length) changes.flyerTypography = typography
  return changes as Partial<StudioDraft>
}

export type StudioPalette = { name: string; background: string; accent: string }

/**
 * Colour combinations from the design system, always available beside the school's own
 * brand colours. Each pair is a background and the accent used for headline and CTA, drawn
 * only from the tokens: teals, greens, yellows, crimson, espresso and the link blues.
 * Dark accents on light grounds and light accents on dark grounds keep copy legible.
 */
export const designPalettes: StudioPalette[] = [
  { name: 'Teal on cream', background: colors.cream, accent: colors.tealInk },
  { name: 'Cream on teal', background: colors.teal, accent: colors.cream },
  { name: 'Green on cream', background: colors.cream, accent: colors.green },
  { name: 'Cream on green', background: colors.green, accent: colors.cream },
  { name: 'Espresso on yellow', background: colors.yellow, accent: colors.espresso },
  { name: 'Yellow on espresso', background: colors.espresso, accent: colors.yellow },
  { name: 'Crimson on cream', background: colors.cream, accent: colors.crimsonDark },
  { name: 'Cream on crimson', background: colors.crimson, accent: colors.cream },
  { name: 'Espresso on cream', background: colors.cream, accent: colors.espresso },
  { name: 'Cream on espresso', background: colors.espresso, accent: colors.cream },
  { name: 'Teal on espresso', background: colors.espresso, accent: colors.teal },
  { name: 'Info blue on cream', background: colors.cream, accent: colors.info },
  { name: 'Cream on link blue', background: colors.link, accent: colors.cream },
]

export function studioPalettes(brand?: BrandContext) {
  const brandPalettes = brand ? [
    { name: 'Brand', background: brand.design.primaryColor, accent: brand.design.accentColor || brand.design.secondaryColor },
    ...(brand.design.extraColors ?? []).map(color => ({ name: color.name, background: color.hex, accent: brand.design.accentColor || brand.design.primaryColor })),
  ] : []
  const seen = new Set<string>()
  return [...brandPalettes, ...designPalettes]
    .filter(color => brandColorPattern.test(color.background) && brandColorPattern.test(color.accent) && color.background.toUpperCase() !== color.accent.toUpperCase())
    .filter(color => {
      const key = `${color.background.toUpperCase()}:${color.accent.toUpperCase()}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

/** Older saved designs already have artwork; explicit false keeps new setup drafts in setup. */
export function hasGeneratedDesign(draft: StudioDraft) {
  return draft.flyerGenerated ?? !!(draft.flyerTemplate && draft.image && (draft.flyerHeadline ?? draft.title).trim())
}

export function photoEditPrompt(prompt: string) {
  return [
    'Edit a school photo for placement in a flyer. Apply only the explicitly requested photo-content changes.',
    'Preserve the same people, faces, bodies, clothing, expressions, and actions unless the request explicitly asks to change them.',
    'Explicitly requested face replacement is allowed, including children’s faces. Use fictional faces unless a replacement is supplied.',
    'Never infer face replacement from requests about cropping, layout, light, or background. Never add text or logos.',
    'Keep the result photorealistic and naturally lit. Do not claim anonymity or consent.',
    `Requested adjustments: ${prompt.trim()}`,
  ].join(' ')
}
/** Versioned input snapshot; no image bytes or private brand data enter the draft. */
export function studioArtworkBrief(draft: StudioDraft) {
  const styling = compositionState(draft)
  delete styling.flyerHeadline
  delete styling.flyerSupportingText
  for (const key of ['flyerBackgroundColor', 'flyerAccentColor']) {
    if (typeof styling[key] === 'string') styling[key] = styling[key].toUpperCase()
  }
  return JSON.stringify({ version: 1, photo: draft.image, template: draft.flyerTemplate,
    output: draft.flyerOutput, headline: (draft.flyerHeadline ?? draft.title).trim(),
    supportingText: (draft.flyerSupportingText ?? draft.summary).trim(), cta: draft.ctaLabel.trim(), footer: draft.location.trim(),
    styling })
}

/** Key order carries no meaning, and a saved draft comes back from storage reordered. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>
    return Object.fromEntries(Object.keys(source).sort().map(key => [key, canonical(source[key])]))
  }
  return value
}

export function studioArtworkNeedsRegeneration(draft: StudioDraft) {
  if (!draft.artworkImage || !draft.artworkBrief) return false
  const current = studioArtworkBrief(draft)
  if (current === draft.artworkBrief) return false
  try {
    return JSON.stringify(canonical(JSON.parse(current))) !== JSON.stringify(canonical(JSON.parse(draft.artworkBrief)))
  } catch { return true }
}

type ArtworkBrief = { photo?: unknown; template?: unknown; output?: unknown; headline?: unknown; supportingText?: unknown
  cta?: unknown; footer?: unknown; styling?: unknown }

function readArtworkBrief(value?: string): ArtworkBrief | null {
  if (!value) return null
  try {
    const brief = JSON.parse(value)
    return brief && typeof brief === 'object' && !Array.isArray(brief) ? brief as ArtworkBrief : null
  } catch { return null }
}

/** What the draft says now that the generated artwork does not: copy, source photo, template. */
export function artworkBriefChanges(draft: StudioDraft) {
  const brief = readArtworkBrief(draft.artworkBrief)
  if (!brief) return []
  const changes: string[] = []
  if ((draft.flyerHeadline ?? draft.title).trim() !== brief.headline ||
    (draft.flyerSupportingText ?? draft.summary).trim() !== brief.supportingText ||
    draft.ctaLabel.trim() !== brief.cta || draft.location.trim() !== brief.footer) changes.push('Updated wording')
  if (draft.image !== brief.photo) changes.push('New photo')
  if (draft.flyerTemplate !== brief.template) changes.push('New template')
  return changes
}

/**
 * The complete state that produced the artwork on screen: the delivered picture, its logo-free
 * master, the raw provider output and attempt, and the copy and settings saved beside them.
 * Restoring it is local work, so a previous design comes back without another model call.
 */
export function artworkRestorePoint(draft: StudioDraft): Partial<StudioDraft> | null {
  if (!draft.artworkImage) return null
  const brief = readArtworkBrief(draft.artworkBrief)
  if (!brief) return null
  const styling = brief.styling && typeof brief.styling === 'object' && !Array.isArray(brief.styling)
    ? brief.styling as Record<string, unknown> : {}
  const number = (value: unknown) => typeof value === 'number' ? value : undefined
  const hex = (value: unknown) => typeof value === 'string' && brandColorPattern.test(value) ? value.toUpperCase() : undefined
  const text = (value: unknown) => typeof value === 'string' ? value : ''
  const choices = Object.entries(flyerDirectionOptions).flatMap(([key, options]) => {
    const value = styling[key]
    return (options as readonly unknown[]).includes(value) ? [[key, value] as const] : []
  })
  const typography = Object.fromEntries(Object.keys(flyerTypeControls)
    .flatMap(key => typeof styling[key] === 'number' ? [[key, styling[key] as number]] : [])) as FlyerTypography
  const photo = text(brief.photo)
  return {
    ...(typeof brief.photo === 'string' ? { image: photo, ...(photo === draft.image ? {} : { imageFileName: undefined, imageFileType: undefined }) } : {}),
    flyerTemplate: text(brief.template) || undefined,
    ...(brief.output && typeof brief.output === 'object' ? { flyerOutput: brief.output as StudioDraft['flyerOutput'] } : {}),
    title: text(brief.headline), flyerHeadline: text(brief.headline),
    summary: text(brief.supportingText), flyerSupportingText: text(brief.supportingText),
    ctaLabel: text(brief.cta), location: text(brief.footer),
    // All four directions are written together, so a partial set cannot be rebuilt faithfully.
    flyerDirection: choices.length === Object.keys(flyerDirectionOptions).length
      ? Object.fromEntries(choices) as FlyerDirection : undefined,
    flyerTypography: Object.keys(typography).length ? typography : undefined,
    flyerStyle: number(styling.flyerStyle),
    flyerPhotoShare: number(styling.flyerPhotoShare),
    flyerPhotoX: number(styling.flyerPhotoX),
    flyerPhotoY: number(styling.flyerPhotoY),
    flyerBackgroundColor: hex(styling.flyerBackgroundColor),
    flyerAccentColor: hex(styling.flyerAccentColor),
    designId: eventThemes.find(theme => theme.id === styling.designId)?.id,
    imageLayout: styling.imageLayout === 'overlay' ? 'overlay' : styling.imageLayout === 'separate' ? 'separate' : undefined,
    ...(typeof draft.logoReserve === 'number' ? { logoReserve: draft.logoReserve } : {}),
    artworkImage: draft.artworkImage, artworkMaster: draft.artworkMaster, artworkRaw: draft.artworkRaw,
    artworkAttempt: draft.artworkAttempt, artworkBrief: draft.artworkBrief, flyerGenerated: true,
  }
}

/**
 * A revision builds on the artwork before the official logo was composited, so the logo
 * never re-enters generation and cannot be drawn twice. A different template starts a
 * fresh composition instead of revising the previous layout.
 */
export function artworkRevision(draft: StudioDraft) {
  if (!draft.artworkImage) return undefined
  let template: unknown
  try { template = (JSON.parse(draft.artworkBrief ?? 'null') as { template?: unknown } | null)?.template }
  catch { template = undefined }
  if (draft.artworkBrief && template !== draft.flyerTemplate) return undefined
  return draft.artworkMaster && draft.artworkMaster !== draft.artworkImage ? draft.artworkMaster : undefined
}

/** Older artwork predates explicit approval. Keep it accessible and protect it on revision. */
export function isApprovedDesign(item: StudioDraft) {
  return hasGeneratedDesign(item) && item.designReview !== 'draft' && !studioArtworkNeedsRegeneration(item)
}

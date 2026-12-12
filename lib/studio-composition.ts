import { brandColorPattern, type BrandContext } from './brand-portal'
import { eventThemes, type StudioDraft } from './content-studio'
import { defaultFlyerDirection, flyerDirectionOptions, flyerTypeControls } from './flyer-direction'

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

export function studioPalettes(brand?: BrandContext) {
  if (!brand) return []
  const { primaryColor, secondaryColor, accentColor, extraColors } = brand.design
  const candidates = [
    { name: 'Brand', background: primaryColor, accent: accentColor || secondaryColor },
    ...(extraColors ?? []).map(color => ({ name: color.name, background: color.hex, accent: accentColor || primaryColor })),
  ]
  return candidates.filter(color => brandColorPattern.test(color.background) && brandColorPattern.test(color.accent) && color.background.toUpperCase() !== color.accent.toUpperCase())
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
  return draft.artworkMaster ?? draft.artworkImage
}

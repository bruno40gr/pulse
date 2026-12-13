import type { StudioDraft } from './content-studio'
import { flyerSpacingPresets, flyerStylePresets, type FlyerTypography } from './flyer-direction'
import { artworkBriefChanges, compositionState } from './studio-composition'

/**
 * Selected refinement controls. They describe the next generation request and change nothing
 * on the canvas or in the draft until that generation succeeds.
 */
export type StudioRefinement = {
  style?: number
  spacing?: FlyerTypography
  palette?: { name: string; background: string; accent: string }
  framing?: 'photo' | 'text'
  notes?: string
}

/** The service rejects instructions over 1,000 characters. */
export const maxRefinementPrompt = 1000

export const photoFramingPresets = [
  { id: 'photo', label: 'Show more photo', share: 62 },
  { id: 'text', label: 'More room for text', share: 35 },
] as const

const styleInstructions: Record<string, string> = {
  straight: 'Keep the art direction straight and restrained.',
  balanced: 'Balance the art direction between restrained and playful.',
  playful: 'Make the art direction playful and curved.',
}

const spacingInstructions: Record<string, string> = {
  tight: 'Set the text tighter.',
  balanced: 'Keep balanced text spacing.',
  wide: 'Give the text more air.',
}

export function stylePreset(style?: number) {
  return flyerStylePresets.find(preset => preset.value === style)
}

export function spacingPreset(spacing?: FlyerTypography) {
  return flyerSpacingPresets.find(preset => preset.typography.lineSpacing === spacing?.lineSpacing)
}

export function photoFramingPreset(framing?: StudioRefinement['framing']) {
  return photoFramingPresets.find(preset => preset.id === framing)
}

/** Only the selected presets become composition values; everything else keeps the draft's. */
export function refinementOverrides(refinement: StudioRefinement): Record<string, string | number> {
  const overrides: Record<string, string | number> = {}
  if (refinement.style !== undefined) overrides.flyerStyle = refinement.style
  if (refinement.spacing) Object.assign(overrides, refinement.spacing)
  if (refinement.palette) {
    overrides.flyerBackgroundColor = refinement.palette.background.toUpperCase()
    overrides.flyerAccentColor = refinement.palette.accent.toUpperCase()
  }
  const framing = photoFramingPreset(refinement.framing)
  if (framing) overrides.flyerPhotoShare = framing.share
  return overrides
}

/** The same selections, written to the draft once the artwork they asked for arrives. */
export function refinementChanges(refinement: StudioRefinement): Partial<StudioDraft> {
  const changes: Partial<StudioDraft> = {}
  if (refinement.style !== undefined) changes.flyerStyle = refinement.style
  if (refinement.spacing) changes.flyerTypography = { ...refinement.spacing }
  if (refinement.palette) {
    changes.flyerBackgroundColor = refinement.palette.background.toUpperCase()
    changes.flyerAccentColor = refinement.palette.accent.toUpperCase()
  }
  const framing = photoFramingPreset(refinement.framing)
  if (framing) changes.flyerPhotoShare = framing.share
  return changes
}

/** Plain language the image model receives alongside the styling values. */
export function refinementInstructions(refinement: StudioRefinement) {
  const instructions: string[] = []
  const style = stylePreset(refinement.style)
  if (style) instructions.push(styleInstructions[style.id])
  const spacing = spacingPreset(refinement.spacing)
  if (spacing) instructions.push(spacingInstructions[spacing.id])
  if (refinement.palette) {
    instructions.push(`Use the ${refinement.palette.name} colors: ${refinement.palette.background.toUpperCase()} background with ${refinement.palette.accent.toUpperCase()} accents.`)
  }
  const framing = photoFramingPreset(refinement.framing)
  if (framing) instructions.push(framing.id === 'photo' ? 'Give the photo more of the artwork.' : 'Leave more room for text than the photo.')
  const notes = refinement.notes?.trim()
  if (notes) instructions.push(notes)
  return instructions
}

/** The request body a Regenerate sends: selected presets, free text, and the draft's own copy. */
export function refinementRequest(draft: StudioDraft, refinement: StudioRefinement, original?: StudioDraft) {
  const instructions = refinementInstructions(refinement)
  if (original) instructions.unshift('Apply only the requested changes and supplied updates. Preserve everything else.')
  return {
    current: { ...compositionState(draft), ...refinementOverrides(refinement) },
    prompt: instructions.join(' '),
  }
}

/** Every choice the reader made, in the order they made it. */
export function refinementSummary(draft: StudioDraft, refinement: StudioRefinement, original?: StudioDraft) {
  const parts: string[] = []
  const style = stylePreset(refinement.style)
  if (style) parts.push(style.label)
  const spacing = spacingPreset(refinement.spacing)
  if (spacing) parts.push(`${spacing.label} text`)
  if (refinement.palette) parts.push(`${refinement.palette.name} colors`)
  const framing = photoFramingPreset(refinement.framing)
  if (framing) parts.push(framing.label)
  const baseline = original ?? draft
  const changes = artworkBriefChanges(draft)
  if ((draft.flyerHeadline ?? draft.title).trim() !== (baseline.flyerHeadline ?? baseline.title).trim() ||
      (draft.flyerSupportingText ?? draft.summary).trim() !== (baseline.flyerSupportingText ?? baseline.summary).trim() ||
      draft.ctaLabel.trim() !== baseline.ctaLabel.trim() || draft.location.trim() !== baseline.location.trim()) changes.push('Updated wording')
  if (draft.image !== baseline.image) changes.push('New photo')
  if (draft.flyerTemplate !== baseline.flyerTemplate) changes.push('New template')
  if ((draft.includeLogo !== false) !== (baseline.includeLogo !== false)) changes.push(draft.includeLogo === false ? 'Remove logo' : 'Include logo')
  parts.push(...new Set(changes))
  const notes = refinement.notes?.trim()
  if (notes) parts.push(notes.length > 60 ? `“${notes.slice(0, 60).trimEnd()}…”` : `“${notes}”`)
  return parts.join(' · ')
}

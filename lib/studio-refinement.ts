import { maxPaletteColors, minPaletteColors, brandColorFields, brandColorPattern, type BrandContext } from './brand-portal'
import type { StudioDraft } from './content-studio'
import { artworkBriefChanges, artworkRevision, compositionState, studioArtworkNeedsRegeneration } from './studio-composition'

export const maxRefinementPrompt = 1000
export const logoSizes = [{ key: 'smaller', label: 'Smaller' }, { key: 'standard', label: 'Standard' }, { key: 'larger', label: 'Larger' }] as const
// Standard is the default: a new design reserves 22% of the width and renders the logo
// across that width. Larger reserves and renders 30%, and is only used when explicitly chosen.
// Legacy artwork keeps its stored 22% reserve and can only grow into empty space.
export function logoSizeOf(draft: StudioDraft) {
  return draft.logoSize ?? 'standard'
}
/** The reserve a new composition must keep clear for the requested logo size. */
export function logoShareFor(size: unknown) {
  return size === 'larger' ? 0.3 : 0.22
}
export function logoReserveOf(draft: StudioDraft) {
  return typeof draft.logoReserve === 'number' ? draft.logoReserve : 22
}
export const suggestionPairs = [
  ['More playful', 'More serious'],
  ['More contrast', 'Softer contrast'],
  ['Larger headline', 'Smaller headline'],
  ['Roomier', 'Tighter'],
] as const
export const suggestions = {
  'More playful': 'Introduce more expressive typography, softer geometry and playful visual rhythm while respecting the school’s visual identity.',
  'More serious': 'Use more restrained typography, straighter geometry and a more deliberate, sophisticated composition.',
  'More contrast': 'Strengthen visual contrast between typography, background and supporting elements while preserving readability and brand identity.',
  'Softer contrast': 'Reduce harsh contrast between typography, background and supporting elements while keeping every word and face legible.',
  'Larger headline': 'Give the headline greater visual prominence while maintaining safe margins and preserving the complete wording.',
  'Smaller headline': 'Reduce the headline so supporting content and imagery breathe, while keeping it the first thing a reader notices.',
  Roomier: 'Increase breathing room between content groups and simplify the composition without reducing readability.',
  Tighter: 'Reduce excessive gaps between related elements while retaining hierarchy, legibility and appropriate kerning.',
} as const
export type Suggestion = keyof typeof suggestions
export const suggestionLabels = Object.keys(suggestions) as Suggestion[]
const conflicts: Suggestion[][] = suggestionPairs.map(pair => [...pair])
export function toggleSuggestion(active: Suggestion[], label: Suggestion) {
  if (active.includes(label)) return active.filter(value => value !== label)
  const conflict = conflicts.find(pair => pair.includes(label))
  return [...active.filter(value => !conflict?.includes(value)), label]
}

const freedomInstructions = {
  Subtle: 'Stay as close as possible to the current composition. Keep layout, type hierarchy, identity, photo composition and colors. Apply only requested changes.',
  Moderate: 'Preserve the recognizable design direction. Adjust composition, spacing, typography, photo treatment and hierarchy as needed for the request.',
  Reimagine: 'Create a substantially different interpretation with a fresh arrangement and alternative hierarchy. Use the template as inspiration. Keep the selected source photo, exact copy, dimensions, school identity and brand rules.',
}
export type Freedom = keyof typeof freedomInstructions
export const freedomOptions = (Object.keys(freedomInstructions) as Freedom[]).map(key => ({ key, label: key }))
/** `color` emphasises one brand colour; `palette` carries a school palette. Both are
 * creative guidance for the model, never a forced styling field. */
export type StudioRefinement = { active: Suggestion[]; color?: string; palette?: { key?: string; name: string; colors: string[] }; freedom: Freedom; notes: string }
export const emptyRefinement: StudioRefinement = { active: [], freedom: 'Moderate', notes: '' }

export function brandSwatches(brand?: BrandContext) {
  if (!brand) return []
  const colors = [...brandColorFields.map(({ key, label }) => ({ name: label, hex: brand.design[key] })), ...(brand.design.extraColors ?? [])]
  const seen = new Set<string>()
  return colors.flatMap(({ hex, name }) => {
    if (!hex || !brandColorPattern.test(hex) || seen.has(hex.toUpperCase())) return []
    seen.add(hex.toUpperCase())
    return [{ name, hex: hex.toUpperCase() }]
  })
}

// Brand palettes have no id. Match the exact saved selection, never an array position.
export function studioPaletteChoices(brand?: BrandContext) {
  const choices = (brand?.design.palettes ?? []).filter(({ name, colors }) =>
    name.trim() && colors.length >= minPaletteColors && colors.length <= maxPaletteColors &&
    colors.every(hex => brandColorPattern.test(hex)))
  return [...new Map(choices.map(option => {
    const key = JSON.stringify([option.name, option.program, ...option.colors])
    return [key, { ...option, key }]
  })).values()]
}

export function refinementRequest(draft: StudioDraft, direction: StudioRefinement, original?: StudioDraft) {
  const { active, freedom, color, palette, notes } = direction
  const current = compositionState(draft)
  const changes = original ? artworkBriefChanges(draft) : []
  const switched = !!original && (draft.flyerTemplate !== original.flyerTemplate || changes.includes('New template'))
  const replaced = !!original && (draft.image !== original.image || changes.includes('New photo'))
  const fresh = switched || replaced || freedom === 'Reimagine'
  const logo = !!original && ((draft.includeLogo !== false) !== (original.includeLogo !== false) ||
    (draft.includeLogo !== false && logoSizeOf(draft) !== logoSizeOf(original)))
  const paletteColors = (palette?.colors ?? []).filter(color => brandColorPattern.test(color))
  const paletteChoice = palette && paletteColors.length >= 3 && paletteColors.length <= 5 ? { name: palette.name, colors: paletteColors } : null
  const paletteChanged = draft.studioPaletteKey !== original?.studioPaletteKey ||
    (!!paletteChoice && !draft.studioPaletteKey)
  const creative = !!original && (active.length > 0 || !!color || paletteChanged || !!notes.trim() || freedom !== 'Moderate' || switched || replaced ||
    (draft.flyerHeadline ?? draft.title) !== (original.flyerHeadline ?? original.title) ||
    (draft.flyerSupportingText ?? draft.summary) !== (original.flyerSupportingText ?? original.summary) ||
    draft.ctaLabel !== original.ctaLabel || draft.location !== original.location || studioArtworkNeedsRegeneration(original))
  const paletteInstruction = paletteChoice
    ? `Prefer the school colour palette ${JSON.stringify(paletteChoice.name)} (${paletteChoice.colors.join(', ')}). Decide how to distribute the colours for legibility. Use only the colours needed, in any order. Preserve exact copy.`
    : ''
  const prompt = !original ? paletteInstruction : [
    switched ? 'Start fresh from the newly selected template. Use its visual direction instead of the old layout.' : '',
    freedomInstructions[freedom],
    ...active.map(label => suggestions[label]),
    paletteInstruction,
    color && `Give the selected brand color ${color} greater prominence throughout the composition for emphasis. Maintain contrast and readability. Keep the other brand colors as support.`,
    notes.trim() && 'Written directions override conflicting suggestions. Combine compatible ideas. Mandatory copy, photo, identity, logo, safety and output rules always apply.',
    notes.trim() && `Written directions: ${notes}`,
  ].filter(Boolean).join('\n')
  return { current, prompt, previous: original && !fresh ? artworkRevision(draft) : undefined,
    pending: creative || logo, logoOnly: logo && !creative }
}

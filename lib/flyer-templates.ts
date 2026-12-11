import { eventThemes, eventTreatment, newStudioDraft, type EventTheme, type StudioDraft } from './content-studio'
import { defaultFlyerDirection, parseFlyerDirection, parseFlyerTypography, type FlyerDirection, type FlyerTypography } from './flyer-direction'
import type { BrandContext } from './brand-portal'

type FlyerTemplate = {
  name: string
  suggestedUses: string
  preview: { headline: string; text: string; cta: string }
  designId: EventTheme
  direction: FlyerDirection
  imageLayout: NonNullable<StudioDraft['imageLayout']>
}

export const flyerTemplates = {
  'early-childhood': {
    name: 'Early Childhood',
    suggestedUses: 'Preschool music and trial classes',
    preview: { headline: 'Little Rockers', text: 'Group music classes', cta: 'Explore the program' },
    designId: 'showcase',
    direction: { composition: 'photo-led', panel: 'light', headline: 'accent-last-line', cta: 'band' },
    imageLayout: 'separate',
  },
  events: {
    name: 'Events',
    suggestedUses: 'Open houses and workshops',
    preview: { headline: 'Open House', text: 'Come see the studio', cta: 'Save your spot' },
    designId: 'songwriting',
    direction: { composition: 'standard', panel: 'light', headline: 'plain', cta: 'band' },
    imageLayout: 'separate',
  },
  performances: {
    name: 'Performances',
    suggestedUses: 'Recitals and student showcases',
    preview: { headline: 'Live Showcase', text: 'An evening of live music', cta: 'Get tickets' },
    designId: 'concert',
    direction: { composition: 'standard', panel: 'dark', headline: 'plain', cta: 'band' },
    imageLayout: 'overlay',
  },
  'teacher-spotlight': {
    name: 'Teacher Spotlight',
    suggestedUses: 'New teachers and instructor profiles',
    preview: { headline: 'Meet Your Teacher', text: 'Get to know our team', cta: '' },
    designId: 'open-mic',
    direction: { composition: 'standard', panel: 'light', headline: 'plain', cta: 'inline' },
    imageLayout: 'separate',
  },
} as const satisfies Record<string, FlyerTemplate>

export type FlyerTemplateId = keyof typeof flyerTemplates
export const flyerTemplateIds = Object.keys(flyerTemplates) as FlyerTemplateId[]

export function isFlyerTemplate(value: unknown): value is FlyerTemplateId {
  return typeof value === 'string' && Object.hasOwn(flyerTemplates, value)
}

export function flyerTemplateSettings(id: FlyerTemplateId) {
  const template = flyerTemplates[id]
  return {
    flyerTemplate: id,
    designId: template.designId,
    flyerDirection: { ...template.direction },
    imageLayout: template.imageLayout,
    flyerTypography: undefined,
    flyerStyle: undefined,
    flyerBackgroundColor: undefined,
    flyerAccentColor: undefined,
  }
}

export const maxDesignTemplateNameLength = 60
export const templateCategories = [
  { id: 'banners', label: 'Banners' }, { id: 'social', label: 'Social Media' },
  { id: 'events', label: 'Events & Posters' }, { id: 'ads', label: 'Ads' },
] as const
export type TemplateCategory = typeof templateCategories[number]['id']
export const maxTemplateSuggestedUsesLength = 300
export type TemplateReference = { id: string; revision: string; title: string; observations: string; prompt: string; suggestedUses?: string }
export const builtInTemplateCategories: Record<FlyerTemplateId, TemplateCategory[]> = {
  'early-childhood': ['social', 'ads'], events: ['banners', 'events'], performances: ['events', 'social'], 'teacher-spotlight': ['social'],
}

export function parseTemplateCategories(input: unknown): TemplateCategory[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > templateCategories.length ||
      input.some(value => !templateCategories.some(category => category.id === value))) throw new Error('Choose one or more template categories.')
  return [...new Set(input as TemplateCategory[])]
}

const accentKeys = ['primaryColor', 'secondaryColor', 'accentColor'] as const
type TemplateAccent = typeof accentKeys[number]
export type ReferenceLayout = {
  name: string
  designId: EventTheme
  direction: FlyerDirection
  imageLayout: NonNullable<StudioDraft['imageLayout']>
  accent: TemplateAccent
  typography: Required<FlyerTypography>
}

export function parseReferenceLayout(value: unknown): ReferenceLayout {
  if (!value || typeof value !== 'object') throw new Error('Invalid template layout')
  const { name, designId, direction, imageLayout, accent, typography } = value as Record<string, unknown>
  const theme = eventThemes.find(option => option.id === designId)
  const accentKey = accentKeys.find(option => option === accent)
  const { lineSpacing, letterSpacing, textGap } = parseFlyerTypography(typography)
  if (typeof name !== 'string' || !name.trim() || name.length > maxDesignTemplateNameLength || !theme || !accentKey ||
      (imageLayout !== 'overlay' && imageLayout !== 'separate') || lineSpacing === undefined || letterSpacing === undefined || textGap === undefined) {
    throw new Error('Invalid template layout')
  }
  return { name: name.trim(), designId: theme.id, direction: parseFlyerDirection(direction), imageLayout,
    accent: accentKey, typography: { lineSpacing, letterSpacing, textGap } }
}

export function referenceLayoutSettings(layout: ReferenceLayout, brand?: BrandContext): Partial<StudioDraft> {
  return { designId: layout.designId, flyerDirection: layout.direction, imageLayout: layout.imageLayout,
    flyerTypography: layout.typography, flyerAccentColor: brand?.design[layout.accent] || undefined,
    flyerBackgroundColor: undefined, flyerTemplate: undefined }
}

export function layoutFromTemplate(template: StudioDraft, brand?: BrandContext): ReferenceLayout {
  const settings = designTemplateSettings(template)
  return { name: template.title, designId: settings.designId, direction: settings.flyerDirection, imageLayout: settings.imageLayout,
    accent: accentKeys.find(key => !!settings.flyerAccentColor && brand?.design[key] === settings.flyerAccentColor) ?? 'accentColor',
    typography: { lineSpacing: 100, letterSpacing: 0, textGap: 100, ...settings.flyerTypography } }
}

export function designTemplateSettings(draft: StudioDraft) {
  return {
    designId: eventTreatment(draft).id,
    flyerDirection: { ...(draft.flyerDirection ?? defaultFlyerDirection) },
    imageLayout: draft.imageLayout ?? ('separate' as const),
    includeLogo: draft.includeLogo ?? true,
    flyerTypography: draft.flyerTypography && { ...draft.flyerTypography },
    flyerStyle: draft.flyerStyle,
    flyerBackgroundColor: draft.flyerBackgroundColor,
    flyerAccentColor: draft.flyerAccentColor,
  }
}

export function newDesignTemplate(draft: StudioDraft, name: string): StudioDraft {
  return {
    ...newStudioDraft('design'),
    ...designTemplateSettings(draft),
    title: name.trim(),
    isDesignTemplate: true,
  }
}

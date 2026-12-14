import type { StudioDraft } from './content-studio'
import { builtInTemplateCategories, designTemplateSettings, flyerTemplateIds, flyerTemplates, flyerTemplateSettings, type TemplateCategory } from './flyer-templates'

/**
 * A template is the saved output of Studio's create flow, so the library belongs to
 * the workspace, not to whichever design happens to be open. The workspace read and
 * every save return the same items, which is what this list is built from.
 *
 * Approved templates are reusable; `templateApproval: 'draft'` marks a template that
 * was saved unfinished and is offered back as a draft to continue.
 */
export function templateLibrary(items: StudioDraft[]) {
  const templates = items.filter(item =>
    item.kind === 'design' && item.status !== 'archived' && !!item.isDesignTemplate && !item.templateApproval)
  const drafts = items.filter(item =>
    item.kind === 'design' && item.status !== 'archived' && !!item.isDesignTemplate && item.templateApproval === 'draft')
  return { templates, drafts }
}

const categoryUses: Record<TemplateCategory, string> = {
  banners: 'Website banners', social: 'Social posts', events: 'Event flyers and posters', ads: 'Promotional ads',
}

/** A saved template's reference image explains it; until one is given, name the format it suits. */
function templateUseLine(template: StudioDraft) {
  const suggestedUses = template.templateReference?.suggestedUses
    ?.trim().replace(/^this template (?:can be used|works well) for\s*:?[ \t]*/i, '').replace(/\s+/g, ' ').replace(/\.$/, '').trim()
  return suggestedUses
    ? suggestedUses[0].toUpperCase() + suggestedUses.slice(1)
    : categoryUses[template.templateCategories?.[0] ?? 'social']
}

export type TemplateChoice = {
  id: string
  name: string
  suggestedUses: string
  preview: { headline: string; text: string; cta: string }
  settings: Partial<StudioDraft>
  categories: TemplateCategory[]
  saved?: StudioDraft
}

/**
 * One selection model for both surfaces: the Templates library and the New design
 * picker read the same saved templates, so a newly approved template needs no refresh.
 */
export function templateChoices(savedTemplates: StudioDraft[] = [], includePlaceholders = true): TemplateChoice[] {
  return [
    ...(includePlaceholders ? flyerTemplateIds.map(id => ({ ...flyerTemplates[id], id, settings: flyerTemplateSettings(id), categories: builtInTemplateCategories[id] })) : []),
    ...savedTemplates.map(template => ({
      id: template.id, name: template.title, suggestedUses: templateUseLine(template),
      preview: { headline: template.title, text: '', cta: '' },
      settings: { ...designTemplateSettings(template), flyerTemplate: template.id },
      categories: template.templateCategories ?? ['social' as const], saved: template,
    })),
  ]
}


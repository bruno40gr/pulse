import type { StudioDraft } from './content-studio'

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

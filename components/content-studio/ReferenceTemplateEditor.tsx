'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { PageHeader } from '@/components/ui/PageHeader'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { Textarea } from '@/components/ui/Textarea'
import { brandImageTypes, brandPortalUrl, requestBrandSource, type BrandContext } from '@/lib/brand-portal'
import type { StudioDraft } from '@/lib/content-studio'
import { layoutFromTemplate, maxDesignTemplateNameLength, referenceLayoutSettings, templateCategories, type ReferenceLayout, type TemplateCategory } from '@/lib/flyer-templates'
import { instagramFeedFlyerOutput } from '@/lib/flyer-formats'
import { colors, spacing, typography } from '@/lib/tokens'
import FlyerCanvas from './FlyerCanvas'
import { isTemplateReferenceImage, templateReferenceTitle, type TemplateSource } from './StudioTemplateReferences'
import styles from './studio.module.css'

const stack = { display: 'grid', gap: spacing.md }
export type StudioLayoutBatch = { observations: string; prompt: string; suggestedUses?: string; layouts: ReferenceLayout[] }
export type TemplateEditorSave = {
  name: string
  categories: TemplateCategory[]
  settings: Partial<StudioDraft>
  review: StudioLayoutBatch
  approve: boolean
}

type LayoutSummary = Pick<StudioLayoutBatch, 'observations' | 'prompt' | 'suggestedUses'>

function requestLayoutChange(tenant: string, layout: ReferenceLayout, prompt: string, template?: { review: LayoutSummary; categories: TemplateCategory[] }) {
  const body = new FormData()
  body.set('kind', template ? 'regenerate-template-layout' : 'refine-template-layout')
  body.set('permission', 'true')
  body.set('layout', JSON.stringify(layout))
  body.set('prompt', prompt.trim())
  if (template) {
    body.set('observations', template.review.observations)
    body.set('previousGuidance', template.review.prompt)
    body.set('suggestedUses', template.review.suggestedUses ?? '')
    if (template.categories.length) body.set('categories', JSON.stringify(template.categories))
  }
  return requestBrandSource<{ layout: ReferenceLayout } & Partial<LayoutSummary>>(tenant, 'analyze', body)
}

export async function generateReferenceTemplate(tenant: string, image: File, categories: TemplateCategory[] = []) {
  const body = new FormData()
  body.set('kind', 'template-layout')
  body.set('permission', 'true')
  body.set('image', image)
  if (categories.length) body.set('categories', JSON.stringify(categories))
  const review = await requestBrandSource<StudioLayoutBatch>(tenant, 'analyze', body)
  if (review.layouts?.length !== 1) throw new Error('A template draft could not be generated.')
  return review
}

export default function ReferenceTemplateEditor({ tenant, brand, draft, source, initialReview, generating, saving, saveError, onSave, onBusyChange, onReplace }: {
  tenant: string
  brand?: BrandContext
  draft: StudioDraft
  source?: TemplateSource
  initialReview?: StudioLayoutBatch
  generating: boolean
  saving: boolean
  saveError?: string
  onSave: (input: TemplateEditorSave) => void
  onReplace: (source: TemplateSource) => void
  onBusyChange: (busy: boolean) => void
}) {
  const initialLayout = layoutFromTemplate(draft, brand)
  const [editedReview, setReview] = useState<StudioLayoutBatch | null>(null)
  const review = editedReview ?? initialReview ?? (!source ? {
    observations: draft.templateReference?.observations ?? '', prompt: draft.templateReference?.prompt ?? '',
    suggestedUses: draft.templateReference?.suggestedUses, layouts: [initialLayout],
  } : null)
  const [nameOverride, setName] = useState<string | null>(null)
  const name = nameOverride ?? (source ? review?.layouts[0]?.name ?? '' : draft.title)
  const [categories, setCategories] = useState(draft.templateCategories ?? [])
  const [prompt, setPrompt] = useState('')
  const [showPrompt, setShowPrompt] = useState(false)
  const replacementInput = useRef<HTMLInputElement>(null)
  const replacementPreview = useRef<string | null>(null)
  useEffect(() => () => { if (replacementPreview.current) URL.revokeObjectURL(replacementPreview.current) }, [])
  const [thumbnailUnavailable, setThumbnailUnavailable] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const current = review?.layouts[0] ?? initialLayout
  const busy = saving || working || generating
  const existingTemplate = draft.isDesignTemplate && !draft.templateApproval

  async function request(replacement?: File) {
    if (busy || (!replacement && review && !prompt.trim())) return
    setError('')
    setWorking(true)
    onBusyChange(true)
    try {
      if (replacement) {
        const nextReview = await generateReferenceTemplate(tenant, replacement, categories)
        const preview = URL.createObjectURL(replacement)
        if (replacementPreview.current) URL.revokeObjectURL(replacementPreview.current)
        replacementPreview.current = preview
        if (!source) setName(override => override ?? name)
        setThumbnailUnavailable(false)
        onReplace({ file: replacement, title: templateReferenceTitle(replacement), preview })
        setReview(nextReview)
      } else if (review) {
        const template = source || draft.templateReference ? { review, categories } : undefined
        const { layout, ...summary } = await requestLayoutChange(tenant, current, prompt, template)
        if (!layout) throw new Error('The change could not be generated.')
        setReview({ ...review, ...summary, layouts: [{ ...layout, name: current.name }] })
      } else if (source) {
        setReview(await generateReferenceTemplate(tenant, source.file, categories))
      }
      setPrompt('')
      setShowPrompt(false)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The template could not be generated.') }
    finally { setWorking(false); onBusyChange(false) }
  }

  const layoutSettings = (layout: ReferenceLayout) => ({ ...referenceLayoutSettings(layout, brand),
    ...(!source && initialLayout.direction.panel === layout.direction.panel ? { flyerBackgroundColor: draft.flyerBackgroundColor } : {}),
    ...(!source && initialLayout.accent === layout.accent ? { flyerAccentColor: draft.flyerAccentColor } : {}),
  })
  const submit = (approve: boolean) => {
    if (busy || !review) return
    if (!name.trim()) { setError('Enter a template name.'); return }
    if (!categories.length) { setError('Choose at least one category.'); return }
    setError('')
    onSave({ name: name.trim(), categories, settings: layoutSettings(current), review, approve })
  }

  const categoriesHeading = useId()
  const thumbnail = source?.preview ?? (draft.templateReference && brandPortalUrl(tenant, draft.templateReference))

  return <>
    <PageHeader title="Template Editor" right={<div className={styles.contentActions}>
      {!existingTemplate && <Button variant="secondary" disabled={!review || busy} onClick={() => submit(false)}>Save draft</Button>}
      <Button disabled={!review || busy} onClick={() => submit(true)}>{saving ? 'Saving…' : existingTemplate ? 'Save changes' : 'Approve & add to library'}</Button>
    </div>} />
    {(!showPrompt && (error || saveError)) && <p role="alert" style={{ margin: `0 0 ${spacing.md}`, color: colors.error }}>{error || saveError}</p>}
    <div className={styles.templateEditorWorkspace}>
      <div className={styles.templateEditorName}>
        <Input label="Template name" value={name} maxLength={maxDesignTemplateNameLength} disabled={saving}
          style={{ fontSize: typography.sizeLg, fontWeight: typography.weightSemibold }}
          onChange={event => { setName(event.target.value); setError('') }} />
      </div>
      <section aria-label="Template preview" aria-busy={working || generating}>
        <SectionTitle>Preview</SectionTitle>
        {(generating || (working && !review)) && <LoadingSkeleton label="Generating template" variant="cards" rows={1} />}
        {review && <FlyerCanvas draft={{ ...draft, ...layoutSettings(current), flyerOutput: draft.flyerOutput ?? instagramFeedFlyerOutput, image: '', imageAlt: '',
            flyerHeadline: 'Your headline', flyerSupportingText: 'Supporting text', ctaLabel: 'Call to action' }} brand={brand} scaledPreview placeholderPhoto />}
      </section>
      <section aria-label="Template controls" style={{ ...stack, gap: spacing.lg }}>
        <div className={styles.templateReviewSummary} style={{ gap: spacing.xl }}>
          <section style={{ ...stack, gap: spacing.lg, alignContent: 'start' }}>
            <SectionTitle style={{ margin: 0 }}><span id={categoriesHeading}>Assign categories</span></SectionTitle>
            <fieldset aria-labelledby={categoriesHeading} className={styles.templateCategories} style={{ gap: spacing.md }} disabled={saving}>
              {templateCategories.map(({ id, label }) => <label key={id} className={styles.contentActions}>
                <input type="checkbox" checked={categories.includes(id)} onChange={event => {
                  setCategories(event.target.checked ? [...categories, id] : categories.filter(category => category !== id))
                  setError('')
                }} />
                {label}
              </label>)}
            </fieldset>
          </section>
          {(review?.observations || review?.suggestedUses) && <section aria-label="About this template"
            style={{ ...stack, gap: spacing.lg, alignContent: 'start', maxWidth: '58ch', ...typography.body, color: colors.textSecondary }}>
            <SectionTitle style={{ margin: 0 }}>About this template</SectionTitle>
            <div style={stack}>
              {review.observations && <p style={{ margin: 0 }}>{review.observations}</p>}
              {review.suggestedUses && <p style={{ margin: 0 }}>{review.suggestedUses}</p>}
            </div>
          </section>}
        </div>
        <div className={styles.contentActions}>
          <Button variant="secondary" disabled={busy} onClick={() => { if (review) { setError(''); setShowPrompt(true) } else void request() }}>
            {generating || working ? 'Generating…' : review ? 'Regenerate' : 'Retry'}
          </Button>
        </div>
      </section>
    </div>
    <Modal isOpen={showPrompt} onClose={busy ? undefined : () => setShowPrompt(false)}>
      <ModalHeader title="Refine this template" onClose={busy ? undefined : () => setShowPrompt(false)} />
      <ModalBody style={stack}>
        {thumbnail && <div className={styles.contentActions}>
          {!thumbnailUnavailable && <figure style={{ margin: 0 }}>
            <figcaption style={typography.label}>Reference image</figcaption>
            {/* eslint-disable-next-line @next/next/no-img-element -- Local or authenticated reference. */}
            <img className={styles.referenceThumbnail} src={thumbnail} alt={source?.title ?? draft.templateReference?.title ?? ''} onError={() => setThumbnailUnavailable(true)} />
          </figure>}
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => replacementInput.current?.click()}>Replace image</Button>
          <input type="file" ref={replacementInput} accept={brandImageTypes.join(',')} aria-label="Replace reference image" hidden onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            if (!isTemplateReferenceImage(file)) { setError('Choose a JPG, PNG, or WebP image up to 4 MB.'); return }
            void request(file)
          }} />
        </div>}
        <Textarea label="What would you like to adjust?" placeholder="For example, use a darker background." rows={4}
          maxLength={600} disabled={busy} value={prompt} onChange={event => setPrompt(event.target.value)} />
        {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" disabled={busy} onClick={() => setShowPrompt(false)}>Cancel</Button>
        <Button disabled={busy || !prompt.trim()} onClick={() => void request()}>{working ? 'Generating…' : 'Regenerate'}</Button>
      </ModalFooter>
    </Modal>
  </>
}

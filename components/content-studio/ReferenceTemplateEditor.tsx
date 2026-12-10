'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ControlButton } from '@/components/ui/ControlButton'
import { Disclosure } from '@/components/ui/Disclosure'
import { Input } from '@/components/ui/Input'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { requestBrandSource, type BrandContext } from '@/lib/brand-portal'
import type { StudioDraft } from '@/lib/content-studio'
import { layoutFromTemplate, maxDesignTemplateNameLength, referenceLayoutSettings, type ReferenceLayout, type TemplateCategory } from '@/lib/flyer-templates'
import { instagramFeedFlyerOutput } from '@/lib/flyer-formats'
import { flyerTypeControls } from '@/lib/flyer-direction'
import { colors, spacing } from '@/lib/tokens'
import FlyerCanvas from './FlyerCanvas'
import { TemplateCategoryChoices, type TemplateSource } from './StudioTemplateReferences'
import styles from './studio.module.css'

const stack = { display: 'grid', gap: spacing.md }
export type StudioLayoutBatch = { observations: string; prompt: string; layouts: ReferenceLayout[] }
export type TemplateEditorSave = {
  name: string
  categories: TemplateCategory[]
  settings: Partial<StudioDraft>
  review: StudioLayoutBatch
  approve: boolean
}

function requestLayoutChange(tenant: string, layout: ReferenceLayout, prompt: string) {
  const body = new FormData()
  body.set('kind', 'refine-template-layout')
  body.set('permission', 'true')
  body.set('layout', JSON.stringify(layout))
  body.set('prompt', prompt.trim())
  return requestBrandSource<{ layout: ReferenceLayout }>(tenant, 'analyze', body)
}

export function DesignLayoutOptions({ tenant, brand, draft, initialReview, onReview, onClose, onUse }: {
  tenant: string
  brand?: BrandContext
  draft: StudioDraft
  initialReview?: StudioLayoutBatch
  onReview: (review: StudioLayoutBatch) => void
  onClose: () => void
  onUse: (settings: Partial<StudioDraft>) => void
}) {
  const [permission, setPermission] = useState(!!initialReview)
  const [review, setReview] = useState(initialReview)
  const [selected, setSelected] = useState(0)
  const [refinement, setRefinement] = useState<ReferenceLayout | null>(null)
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = review?.layouts[selected]

  const storeReview = (next: StudioLayoutBatch) => { setReview(next); onReview(next) }

  async function generate() {
    if (busy || !permission) return
    const body = new FormData()
    body.set('kind', 'design-layouts')
    body.set('permission', 'true')
    body.set('brief', JSON.stringify({
      headline: draft.flyerHeadline ?? draft.title, supportingText: draft.flyerSupportingText ?? draft.summary,
      callToAction: draft.ctaLabel.slice(0, 140), output: draft.flyerOutput, hasPhoto: !!draft.image, typography: draft.flyerTypography,
      brandRules: brand?.design.layoutRules.slice(0, 1000), referenceNotes: brand?.references.slice(0, 3).map(item => item.notes.slice(0, 280)),
    }))
    body.set('typography', JSON.stringify(draft.flyerTypography ?? {}))
    setError('')
    setBusy(true)
    try {
      const result = await requestBrandSource<StudioLayoutBatch>(tenant, 'analyze', body)
      if (result.layouts?.length !== 4) throw new Error('Layout generation is unavailable in this preview.')
      storeReview(result)
      setSelected(0)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The layouts could not be generated.') }
    finally { setBusy(false) }
  }

  async function refine() {
    if (busy || !permission || !current || !prompt.trim() || refinement) return
    setError('')
    setBusy(true)
    try {
      const result = await requestLayoutChange(tenant, current, prompt)
      if (!result.layout) throw new Error('A layout change is unavailable in this preview.')
      setRefinement(result.layout)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The change could not be previewed.') }
    finally { setBusy(false) }
  }

  const preview = (layout: ReferenceLayout) => <FlyerCanvas draft={{ ...draft, ...referenceLayoutSettings(layout, brand) }} brand={brand} scaledPreview />
  return <Modal isOpen size="wide" onClose={busy ? undefined : onClose}>
    <ModalHeader title="Design options" onClose={busy ? undefined : onClose} />
    <ModalBody style={{ ...stack, containerType: 'inline-size' }}>
      {!review ? <label><input type="checkbox" checked={permission} disabled={busy} onChange={event => setPermission(event.target.checked)} /> Send the design copy and brand guidance to OpenAI. Photos stay in Studio.</label> : <>
        <p style={{ margin: 0 }}>{review.observations}</p>
        {review.prompt && <Disclosure summary="Design guidance"><p>{review.prompt}</p></Disclosure>}
        <div className={styles.flyerTemplateGrid}>
          {review.layouts.map((layout, index) => <ControlButton key={index} type="button" kind="card" disabled={busy || !!refinement}
            selected={selected === index} aria-pressed={selected === index} onClick={() => { setSelected(index); setError('') }}
            style={{ gridTemplateColumns: 'minmax(0, 1fr)', justifyItems: 'stretch' }}>
            <div aria-hidden="true">{preview(layout)}</div>
            <span style={{ overflowWrap: 'anywhere' }}>{layout.name}</span>
          </ControlButton>)}
        </div>
        {refinement && current ? <div style={stack}>
          <div className={styles.flyerTemplateGrid}>
            <div><strong>Current</strong>{preview(current)}</div>
            <div><strong>Proposed</strong>{preview(refinement)}</div>
          </div>
          <div className={styles.actions}>
            <Button onClick={() => {
              storeReview({ ...review, layouts: review.layouts.map((layout, index) => index === selected ? refinement : layout) })
              setRefinement(null)
              setPrompt('')
            }}>Apply change</Button>
            <Button variant="secondary" onClick={() => setRefinement(null)}>Discard change</Button>
          </div>
        </div> : <div style={stack}>
          <Textarea label="What should change in this layout?" rows={2} maxLength={600} disabled={busy} value={prompt} onChange={event => setPrompt(event.target.value)} />
          <div><Button variant="secondary" disabled={busy || !permission || !prompt.trim()} onClick={() => void refine()}>{busy ? 'Preparing preview…' : 'Preview change'}</Button></div>
        </div>}
      </>}
      {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
    </ModalBody>
    <ModalFooter>
      <Button variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
      {current ? <Button disabled={busy || !!refinement} onClick={() => onUse(referenceLayoutSettings(current, brand))}>Use this layout</Button>
        : <Button disabled={busy || !permission} onClick={() => void generate()}>{busy ? 'Generating…' : 'Generate four layouts'}</Button>}
    </ModalFooter>
  </Modal>
}

export default function ReferenceTemplateEditor({ tenant, brand, draft, source, saving, saveError, onSave, onBusyChange }: {
  tenant: string
  brand?: BrandContext
  draft: StudioDraft
  source?: TemplateSource
  saving: boolean
  saveError?: string
  onSave: (input: TemplateEditorSave) => void
  onBusyChange: (busy: boolean) => void
}) {
  const initialLayout = layoutFromTemplate(draft, brand)
  const [review, setReview] = useState<StudioLayoutBatch | null>(() => source ? null : {
    observations: draft.templateReference?.observations ?? '', prompt: draft.templateReference?.prompt ?? '', layouts: [initialLayout],
  })
  const [name, setName] = useState(draft.title)
  const [categories, setCategories] = useState(draft.templateCategories ?? source?.categories ?? [])
  const [permission, setPermission] = useState(false)
  const [refinement, setRefinement] = useState<ReferenceLayout | null>(null)
  const [prompt, setPrompt] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const current = review?.layouts[0] ?? initialLayout
  const busy = saving || working
  const existingTemplate = draft.isDesignTemplate && !draft.templateApproval

  function updateLayout(layout: ReferenceLayout) {
    setReview(previous => previous ? { ...previous, layouts: [layout] } : previous)
  }

  async function request() {
    if (busy || !permission || refinement || (review && !prompt.trim())) return
    setError('')
    setWorking(true)
    onBusyChange(true)
    try {
      if (review) {
        const result = await requestLayoutChange(tenant, current, prompt)
        if (!result.layout) throw new Error('The change could not be generated.')
        setRefinement(result.layout)
      } else if (source?.file || source?.reference) {
        const body = new FormData()
        body.set('kind', 'template-layout')
        body.set('permission', 'true')
        if (categories.length) body.set('categories', JSON.stringify(categories))
        if (source.file) body.set('image', source.file)
        else if (source.reference) { body.set('id', source.reference.id); body.set('revision', source.reference.revision) }
        const result = await requestBrandSource<StudioLayoutBatch>(tenant, 'analyze', body)
        if (result.layouts?.length !== 1) throw new Error('A template draft could not be generated.')
        setReview(result)
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The template could not be generated.') }
    finally { setWorking(false); onBusyChange(false) }
  }

  const layoutSettings = (layout: ReferenceLayout) => ({ ...referenceLayoutSettings(layout, brand),
    ...(!source && initialLayout.direction.panel === layout.direction.panel ? { flyerBackgroundColor: draft.flyerBackgroundColor } : {}),
    ...(!source && initialLayout.accent === layout.accent ? { flyerAccentColor: draft.flyerAccentColor } : {}),
  })
  const submit = (approve: boolean) => {
    if (busy || !review || refinement) return
    if (!name.trim()) { setError('Enter a template name.'); return }
    if (!categories.length) { setError('Choose at least one category.'); return }
    setError('')
    onSave({ name: name.trim(), categories, settings: layoutSettings(current), review, approve })
  }

  return <div className={styles.templateEditorWorkspace}>
    <section aria-label="Template preview">
      <h2>{refinement ? 'Proposed layout' : 'Preview'}</h2>
      <FlyerCanvas draft={{ ...draft, ...layoutSettings(refinement ?? current), flyerOutput: draft.flyerOutput ?? instagramFeedFlyerOutput, image: '', imageAlt: '',
        flyerHeadline: 'Your headline', flyerSupportingText: 'Supporting text', ctaLabel: 'Call to action' }} brand={brand} scaledPreview placeholderPhoto />
      {review?.observations && <p>{review.observations}</p>}
      {review?.prompt && <div><h3>Design guidance</h3><p>{review.prompt}</p></div>}
    </section>
    <section aria-label="Template controls" style={stack}>
      <Input label="Template name" value={name} maxLength={maxDesignTemplateNameLength} disabled={busy}
        onChange={event => { setName(event.target.value); setError('') }} />
      <TemplateCategoryChoices value={categories} onChange={value => { setCategories(value); setError('') }} disabled={busy} />
      <fieldset disabled={!review || busy || !!refinement} className={styles.templateStylingControls}>
        <legend>Edit template styling</legend>
        <Select label="Background tone" value={current.direction.panel} onChange={event => {
          const panel = event.target.value as ReferenceLayout['direction']['panel']
          updateLayout({ ...current, direction: { ...current.direction, panel } })
        }}>
          <option value="brand">Brand color</option><option value="light">Light</option><option value="dark">Dark</option>
        </Select>
        {(Object.keys(flyerTypeControls) as (keyof typeof flyerTypeControls)[]).map(key => {
          const rule = flyerTypeControls[key]
          return <Input key={key} type="range" label={rule.label} min={rule.min} max={rule.max} value={current.typography[key]}
            onChange={event => updateLayout({ ...current, typography: { ...current.typography, [key]: Number(event.target.value) } })} />
        })}
      </fieldset>
      <Textarea label="What should change in this layout?" rows={3} maxLength={600} disabled={!review || busy || !!refinement}
        value={prompt} onChange={event => setPrompt(event.target.value)} />
      {!permission && <label><input type="checkbox" checked={permission} disabled={busy} onChange={event => setPermission(event.target.checked)} /> {review ? 'Send this layout and change request to OpenAI.' : 'I have permission to send this reference to OpenAI.'}</label>}
      <div className={styles.contentActions}>
        {refinement ? <>
          <Button onClick={() => { updateLayout(refinement); setRefinement(null); setPrompt('') }}>Apply change</Button>
          <Button variant="secondary" onClick={() => setRefinement(null)}>Discard change</Button>
        </> : <Button variant="secondary" disabled={busy || !permission || (!!review && !prompt.trim())} onClick={() => void request()}>
          {working ? 'Generating…' : review ? 'Retry' : 'Generate draft'}
        </Button>}
      </div>
      {(error || saveError) && <p role="alert" style={{ margin: 0, color: colors.error }}>{error || saveError}</p>}
      <div className={styles.contentActions}>
        {!existingTemplate && <Button variant="secondary" disabled={!review || busy || !!refinement} onClick={() => submit(false)}>Save draft</Button>}
        <Button disabled={!review || busy || !!refinement} onClick={() => submit(true)}>{saving ? 'Saving…' : existingTemplate ? 'Save changes' : 'Approve & add to library'}</Button>
      </div>
    </section>
  </div>
}

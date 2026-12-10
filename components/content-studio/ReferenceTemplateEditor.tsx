'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ControlButton } from '@/components/ui/ControlButton'
import { Disclosure } from '@/components/ui/Disclosure'
import { Input } from '@/components/ui/Input'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { brandImageTypes, brandPortalUrl, maxBrandImageBytes, requestBrandSource, type BrandContext } from '@/lib/brand-portal'
import type { StudioDraft } from '@/lib/content-studio'
import { referenceLayoutSettings, type ReferenceLayout } from '@/lib/flyer-templates'
import { colors, spacing } from '@/lib/tokens'
import FlyerCanvas from './FlyerCanvas'
import styles from './studio.module.css'

const stack = { display: 'grid', gap: spacing.md }
export type StudioLayoutBatch = { observations: string; prompt: string; layouts: ReferenceLayout[] }

export default function ReferenceTemplateEditor({ tenant, brand, draft, mode, initialReview, onReview, onClose, onUse }: {
  tenant: string
  brand?: BrandContext
  draft: StudioDraft
  onClose: () => void
  mode: 'design' | 'template'
  initialReview?: StudioLayoutBatch
  onReview?: (review: StudioLayoutBatch) => void
  onUse: (settings: Partial<StudioDraft>, name: string) => void
}) {
  const designMode = mode === 'design'
  const references = brand?.references ?? []
  const [referenceId, setReferenceId] = useState(references[0]?.id ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [uploadedPreview, setUploadedPreview] = useState('')
  const [permission, setPermission] = useState(!!initialReview)
  const [review, setReview] = useState<StudioLayoutBatch | null>(initialReview ?? null)
  const [selected, setSelected] = useState(0)
  const [refinement, setRefinement] = useState<ReferenceLayout | null>(null)
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const reference = references.find(item => item.id === referenceId)
  const sourceImage = file ? uploadedPreview : reference && brandPortalUrl(tenant, { id: reference.id, revision: reference.revision })
  const current = review?.layouts[selected]

  useEffect(() => {
    if (!file) { setUploadedPreview(''); return }
    const url = URL.createObjectURL(file)
    setUploadedPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const storeReview = (next: StudioLayoutBatch) => { setReview(next); onReview?.(next) }

  async function generate() {
    if (busy || !permission || (!designMode && !file && !reference)) return
    const body = new FormData()
    body.set('kind', designMode ? 'design-layouts' : 'template-layout')
    body.set('permission', 'true')
    if (designMode) {
      body.set('brief', JSON.stringify({ headline: draft.flyerHeadline ?? draft.title,
        supportingText: draft.flyerSupportingText ?? draft.summary, callToAction: draft.ctaLabel.slice(0, 140),
        output: draft.flyerOutput, hasPhoto: !!draft.image, typography: draft.flyerTypography,
        brandRules: brand?.design.layoutRules.slice(0, 1000), referenceNotes: brand?.references.slice(0, 3).map(item => item.notes.slice(0, 280)),
      }))
      body.set('typography', JSON.stringify(draft.flyerTypography ?? {}))
    } else if (file) body.set('image', file)
    else if (reference) { body.set('id', reference.id); body.set('revision', reference.revision) }
    setError('')
    setBusy(true)
    try {
      const result = await requestBrandSource<StudioLayoutBatch>(tenant, 'analyze', body)
      if (!Array.isArray(result.layouts) || result.layouts.length !== (designMode ? 4 : 1)) throw new Error('Layout generation is unavailable in this preview.')
      storeReview(result)
      setSelected(0)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The layouts could not be generated.') }
    finally { setBusy(false) }
  }

  async function refine() {
    if (busy || !permission || !current || !prompt.trim() || refinement) return
    const body = new FormData()
    body.set('kind', 'refine-template-layout')
    body.set('permission', 'true')
    body.set('layout', JSON.stringify(current))
    body.set('prompt', prompt.trim())
    setError('')
    setBusy(true)
    try {
      const result = await requestBrandSource<{ layout: ReferenceLayout }>(tenant, 'analyze', body)
      if (!result.layout) throw new Error('A layout change is unavailable in this preview.')
      setRefinement(result.layout)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The change could not be previewed.') }
    finally { setBusy(false) }
  }

  const preview = (layout: ReferenceLayout) => <FlyerCanvas draft={{ ...draft, ...referenceLayoutSettings(layout, brand),
    ...(!designMode ? { image: '', imageAlt: '' } : {}),
  }} brand={brand} thumbnail={!designMode} scaledPreview={designMode} />
  return <Modal isOpen size="wide" onClose={busy ? undefined : onClose}>
    <ModalHeader title={designMode ? 'Design options' : review ? 'Template Editor' : 'Create from reference'} onClose={busy ? undefined : onClose} />
    <ModalBody style={{ ...stack, containerType: 'inline-size' }}>
      {!review ? <>
        {!designMode && <>
        {references.length > 0 && <Select label="Reference design" value={file ? '' : referenceId} disabled={busy} onChange={event => {
          setFile(null); setReferenceId(event.target.value); setError('')
        }}>
          <option value="">Choose a saved reference</option>
          {references.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </Select>}
        <Input label="Upload a reference image" type="file" accept={brandImageTypes.join(',')} disabled={busy} onChange={event => {
          const next = event.target.files?.[0]
          if (next && (!brandImageTypes.includes(next.type) || next.size > maxBrandImageBytes)) {
            event.target.value = ''
            setFile(null)
            setError('Choose a JPG, PNG, or WebP design up to 4 MB.')
            return
          }
          setFile(next ?? null); setError('')
        }} />
        </>}
        <label><input type="checkbox" checked={permission} disabled={busy} onChange={event => setPermission(event.target.checked)} /> {designMode ? 'Send the design copy and brand guidance to OpenAI. Photos stay in Studio.' : 'I have permission to send this reference to OpenAI.'}</label>
      </> : <>
        <p style={{ margin: 0 }}>{review.observations}</p>
        {review.prompt && <Disclosure summary="Design guidance"><p>{review.prompt}</p></Disclosure>}
        <div className={designMode ? styles.flyerTemplateGrid : undefined}
          style={designMode ? undefined : { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.md }}>
          {designMode ? review.layouts.map((layout, index) => <ControlButton key={index} type="button" kind="card" disabled={busy || !!refinement}
            selected={selected === index} aria-pressed={selected === index} onClick={() => { setSelected(index); setError('') }}
            style={{ gridTemplateColumns: 'minmax(0, 1fr)', justifyItems: 'stretch' }}>
            <div aria-hidden="true">{preview(layout)}</div>
            <span style={{ overflowWrap: 'anywhere' }}>{layout.name}</span>
          </ControlButton>) : current && <>
            {sourceImage && <div><strong>Original reference</strong>
              {/* eslint-disable-next-line @next/next/no-img-element -- Private and browser-local reference. */}
              <img src={sourceImage} alt={reference?.title ?? 'Uploaded reference design'} style={{ display: 'block', width: '100%', objectFit: 'contain' }} />
            </div>}
            <div><strong>Template draft</strong><div className={styles.flyerTemplatePreview}>{preview(current)}</div></div>
          </>}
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
          <div><Button variant="secondary" disabled={busy || !prompt.trim()} onClick={() => void refine()}>{busy ? 'Preparing preview…' : 'Preview change'}</Button></div>
        </div>}
      </>}
      {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
    </ModalBody>
    <ModalFooter>
      <Button variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
      {current ? <Button disabled={busy || !!refinement} onClick={() => onUse(referenceLayoutSettings(current, brand), current.name)}>{designMode ? 'Use this layout' : 'Save as template'}</Button>
        : <Button disabled={busy || !permission || (!designMode && !reference && !file)} onClick={() => void generate()}>{busy ? 'Generating…' : designMode ? 'Generate four layouts' : 'Generate template draft'}</Button>}
    </ModalFooter>
  </Modal>
}

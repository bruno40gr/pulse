'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { type BrandContext } from '@/lib/brand-portal'
import { BrandSwatch } from '@/components/settings/BrandWebsiteImport'
import { SlidePanel } from '@/components/ui/SlidePanel'
import { SlidePanelHeader } from '@/components/ui/SlidePanelHeader'
import { SlidePanelContent } from '@/components/ui/SlidePanelContent'
import { SlidePanelActionBar } from '@/components/ui/SlidePanelActionBar'
import { LoadingButton } from '@/components/ui/LoadingButton'
import { Toast } from '@/components/ui/Toast'
import { Notice } from '@/components/ui/Notice'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { useIsMobile } from '@/lib/useMediaQuery'
import { Checkbox } from '@/components/ui/Checkbox'
import { Button } from '@/components/ui/Button'
import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { Disclosure } from '@/components/ui/Disclosure'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import FlyerCopyPolish from './FlyerCopyPolish'
import FlyerTemplatePicker, { TemplateThumbnail, templateChoices } from './FlyerTemplatePicker'
import { flyerColors } from './FlyerCanvas'
import { eventThemes, type EventTheme, type StudioDraft } from '@/lib/content-studio'
import { defaultFlyerDirection, flyerSpacingPresets, flyerStylePresets, type FlyerDirection, type FlyerTypography } from '@/lib/flyer-direction'
import { defaultFlyerOutput, flyerFormat, flyerPlatforms, maxFlyerEdge, minFlyerEdge } from '@/lib/flyer-formats'
import { flyerRequestUrl } from '@/lib/headliner-flyer'
import { flyerTemplates, isFlyerTemplate } from '@/lib/flyer-templates'
import { artworkRestorePoint, artworkRevision, compositionChanges, hasGeneratedDesign, studioPalettes, studioArtworkBrief, studioArtworkNeedsRegeneration } from '@/lib/studio-composition'
import { maxRefinementPrompt, photoFramingPresets, refinementChanges, refinementRequest, refinementSummary, type StudioRefinement } from '@/lib/studio-refinement'
import { photoCropId, photoTypes, photoUses, type PhotoUse } from '@/lib/student-photos'
import { colors, spacing, typography } from '@/lib/tokens'
import styles from './studio.module.css'

const stack = { display: 'grid', gap: spacing.md, minWidth: 0 }
const actions = { display: 'flex', flexWrap: 'wrap', gap: spacing.sm } as const
const hint = { margin: 0, color: colors.textSecondary, ...typography.bodySmall } as const

const directionLabels = {
  composition: { standard: 'Standard', 'photo-led': 'Photo-led' },
  panel: { brand: 'Brand primary color', light: 'Light brand color', dark: 'Dark brand color' },
  headline: { plain: 'Single color', 'accent-last-line': 'Uppercase with the last line in the accent colour' },
  cta: { inline: 'Inline text', band: 'CTA band' },
} satisfies { [Key in keyof FlyerDirection]: Record<FlyerDirection[Key], string> }

export default function EventFlyerEditor({ draft: original, tenant, brand, onChange: update, onReplace, approving, onPreview, onChoosePhoto, onUploadPhoto, onStatus, savedTemplates, uploadingPhoto = false, onGenerating, onApprove }: {
  draft: StudioDraft
  tenant: string
  brand?: BrandContext
  onChange: (changes: Partial<StudioDraft>) => void
  onPreview: (image: string | null) => void
  onChoosePhoto: () => void
  onStatus: (message: string) => void
  savedTemplates?: StudioDraft[]
  uploadingPhoto?: boolean
  onGenerating?: (generating: boolean) => void
  onReplace: (draft: StudioDraft) => void
  approving: boolean
  onUploadPhoto?: (file: File, use: PhotoUse, apply?: (changes: Partial<StudioDraft>) => void) => Promise<void>
  onApprove?: (draft: StudioDraft) => Promise<boolean>
}) {
  const mobile = useIsMobile(820)
  const [edits, setEdits] = useState<Partial<StudioDraft>>({})
  const draft = { ...original, ...edits }
  const [phase, setPhase] = useState('')
  const [polishing, setPolishing] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [busy, setBusy] = useState<'compose' | null>(null)
  const [designPrompt, setDesignPrompt] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  // A rejected layout keeps its saved master, so the logo can be placed without paying again.
  const [recover, setRecover] = useState<{ master: string; canPlace: boolean; strayMark: boolean; attempt?: string; raw?: string } | null>(null)
  const [choosingTemplate, setChoosingTemplate] = useState(false)
  // The first result offers Approve design or Refine. Refining builds the next request from
  // presets and free text; nothing is generated until Regenerate is pressed.
  const [improving, setImproving] = useState(false)
  const [refinement, setRefinement] = useState<StudioRefinement>({})
  // The state that produced the artwork before this revision, restored without a model call.
  const [previous, setPrevious] = useState<StudioDraft | null>(null)
  useEffect(() => {
    if (status !== 'Previous design restored.') return
    const timer = setTimeout(() => setStatus(''), 4000)
    return () => clearTimeout(timer)
  }, [status])
  const mounted = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const design = draft.kind === 'design'
  const generated = design && hasGeneratedDesign(original)
  const onChange = (changes: Partial<StudioDraft>) => {
    setRecover(null)
    if (generated) setEdits(current => ({ ...current, ...changes }))
    else update(changes)
  }
  const resetPanel = () => {
    setImproving(false)
    setChoosingTemplate(false)
    setRefinement({})
    setDesignPrompt('')
    setEdits({})
    setPhotoError('')
    setRecover(null)
    setError('')
  }
  const selections = { ...refinement, notes: designPrompt }
  const summary = refinementSummary(draft, selections, original)
  const request = refinementRequest(draft, selections, generated ? original : undefined)
  const tooLong = request.prompt.length > maxRefinementPrompt
  const templateName = draft.flyerTemplate
    ? isFlyerTemplate(draft.flyerTemplate) ? flyerTemplates[draft.flyerTemplate].name
      : savedTemplates?.find(template => template.id === draft.flyerTemplate)?.title
    : undefined
  const selectedTemplate = templateChoices(savedTemplates).find(choice => choice.id === draft.flyerTemplate)
  const direction = draft.flyerDirection ?? defaultFlyerDirection
  function changeDirection<Key extends keyof FlyerDirection>(key: Key, value: FlyerDirection[Key]) {
    onChange({
      flyerDirection: { ...direction, [key]: value },
      ...(key === 'composition' && value === 'photo-led' ? { imageLayout: 'separate' } : {}),
    })
  }
  const output = draft.flyerOutput ?? defaultFlyerOutput
  const format = flyerFormat(output)
  const platform = flyerPlatforms.find(platform => platform.id === output.platform)
  const changePlatform = (id: string) => {
    const selected = flyerPlatforms.find(platform => platform.id === id)
    if (id === 'custom') onChange({ flyerOutput: { platform: 'custom', width: format?.width ?? 1080, height: format?.height ?? 1350, use: format?.use ?? 'website' } })
    if (selected) onChange({ flyerOutput: { platform: selected.id, size: selected.sizes[0].id } })
  }

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; onPreview(null) }
  }, [onPreview])

  const send = async (body: Record<string, unknown>) => {
    const response = await fetch(flyerRequestUrl(tenant), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, draftId: draft.id, kind: draft.kind }),
    })
    const data = await response.json()
    if (!mounted.current) throw new Error('The flyer editor has closed.')
    if (!response.ok) throw Object.assign(new Error(typeof data.error === 'string' ? data.error : 'The flyer could not be updated.'),
      { master: typeof data.master === 'string' ? data.master : undefined, canPlace: data.canPlaceLogo === true,
        attempt: typeof data.attempt === 'string' ? data.attempt : undefined,
        raw: typeof data.raw === 'string' ? data.raw : undefined,
        reason: typeof data.reason === 'string' ? data.reason : undefined })
    return data
  }

  const describeChanges = (composition: Record<string, unknown>) => {
    const labels: Record<string, string> = { flyerStyle: 'art style', lineSpacing: 'text spacing', letterSpacing: 'text spacing',
      textGap: 'text spacing', flyerBackgroundColor: 'background colour', flyerAccentColor: 'accent colour',
      composition: 'layout', panel: 'text panel', headline: 'headline emphasis', cta: 'call to action', designId: 'layout', imageLayout: 'photo placement' }
    const changed = [...new Set(Object.entries(composition).filter(([, value]) => value !== null)
      .map(([key]) => labels[key]).filter((label): label is string => !!label))]
    return changed.length ? `Regenerated: ${changed.join(', ')}.` : 'AI kept the current design.'
  }

  const changePhoto = async (instruction: string) => {
    try {
      const edit = await send({ action: 'edit', photo: draft.image, prompt: instruction, permission: true, overlay: false, output })
      const saved = await send({ action: 'save-photo', attempt: edit.attempt,
        title: `${draft.imageFileName || 'Studio photo'} — edited`.slice(0, 120), uses: edit.allowedUses,
        note: 'Regenerated from the design prompt.' })
      if (saved.url) onChange({ image: saved.url, imageFileName: saved.title, imageFileType: 'image/jpeg' })
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'The photo could not be changed.')
    }
  }

  const acceptArtwork = async (result: { image: string; master?: string; raw?: string; attempt?: string }) => {
    if (typeof result.image !== 'string' || !result.image.startsWith('data:image/jpeg;base64,')) throw new Error('The generated artwork is unavailable.')
    setPhase('Saving your artwork…')
    const bytes = await fetch(result.image).then(response => response.blob())
    const crop = photoCropId(draft.image, tenant)
    const upload = await fetch(`/api/website-content/assets?tenant=${tenant}`, {
      method: 'POST', body: bytes, headers: { 'Content-Type': bytes.type, 'x-studio-photo-use': format?.use ?? 'website', ...(crop ? { 'x-studio-photo-crop': crop } : {}) },
    })
    const asset = await upload.json()
    if (!upload.ok || !asset.url) throw new Error(asset.error || 'The artwork could not be saved.')
    setPhase('Finishing up…')
    const preview = new Image()
    preview.src = asset.url
    await preview.decode().catch(() => { throw new Error('The saved artwork could not be loaded.') })
    if (!mounted.current) return
    const next = { ...draft, ...refinementChanges(selections) }
    const prior = studioArtworkNeedsRegeneration(original) ? artworkRestorePoint(original) : original
    setPrevious(generated && prior ? { ...original, ...prior } : null)
    onReplace({ ...next, artworkImage: asset.url, artworkMaster: result.master ?? undefined, artworkRaw: result.raw ?? undefined,
      artworkAttempt: typeof result.attempt === 'string' ? result.attempt : undefined,
      artworkBrief: studioArtworkBrief(next), flyerGenerated: true })
    resetPanel()
  }

  const compose = async () => {
    if (busy || tooLong || uploadingPhoto || polishing) return
    const initial = !generated
    setImproving(false)
    setRecover(null)
    setPhase(initial ? 'Creating your design…' : 'Refining your design…')
    setBusy('compose')
    onGenerating?.(true)
    setError('')
    setStatus('')
    onStatus('')
    try {
      if (design && draft.image) {
        const result = await send({ action: 'artwork', ...request,
          permission: true, photo: draft.image, previous: initial || draft.image !== original.image ? undefined : artworkRevision(draft),
          templateId: draft.flyerTemplate, includeLogo: draft.includeLogo, title: draft.flyerHeadline ?? draft.title,
          supportingText: draft.flyerSupportingText ?? draft.summary, cta: draft.ctaLabel,
          location: draft.location, output })
        await acceptArtwork(result)
        return
      }
      const result = await send({ action: 'compose', current: request.current, prompt: request.prompt,
        photo: draft.image || undefined, canvas: { width: format?.width ?? 0, height: format?.height ?? 0 },
        title: draft.flyerHeadline ?? draft.title, supportingText: draft.flyerSupportingText ?? draft.summary,
        location: draft.location, date: draft.date, time: draft.time, output, hasPhoto: !!draft.image })
      const changes = compositionChanges(result.composition, draft)
      onReplace({ ...draft, ...changes, flyerGenerated: true })
      setStatus(initial ? 'Your design is ready.' : describeChanges(result.composition ?? {}))
      setDesignPrompt('')
      setRefinement({})
      setChoosingTemplate(false)
      const photoChange = typeof result.composition?.photoChange === 'string' ? result.composition.photoChange.trim() : ''
      if (photoChange && draft.image) await changePhoto(photoChange)
    } catch (failure) {
      if (mounted.current) {
        setError(failure instanceof Error ? failure.message : 'The design could not be regenerated.')
        const kept = failure as { master?: string; canPlace?: boolean; attempt?: string; raw?: string }
        setRecover(kept.master ? { master: kept.master, attempt: kept.attempt, raw: kept.raw, canPlace: kept.canPlace === true,
          strayMark: (kept as { reason?: string }).reason === 'top edge' } : null)
      }
    } finally {
      if (mounted.current) { setBusy(null); onGenerating?.(false) }
    }
  }

  /** Place the logo on the artwork that already exists. No generation, no charge. */
  const placeLogoOnSavedArtwork = async () => {
    if (!recover?.canPlace || busy) return
    setBusy('compose')
    onGenerating?.(true)
    setPhase('Placing the logo…')
    setError('')
    try {
      const result = await send({ action: 'brand', master: recover.master, output })
      await acceptArtwork({ ...result, master: recover.master, attempt: recover.attempt, raw: recover.raw })
      setStatus(recover.strayMark
        // The logo is placed, but the mark the check found is still in the picture: this is not
        // a clean, finished design and must not be described as one.
        ? 'Logo placed on the saved artwork. A stray mark still shows at the top of this picture.'
        : '')
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'The saved artwork could not be used.')
    } finally {
      if (mounted.current) { setBusy(null); onGenerating?.(false) }
    }
  }

  const colorPreview = flyerColors(draft, brand)
  const headline = draft.flyerHeadline ?? draft.title.slice(0, 100)
  const supportingText = draft.flyerSupportingText ?? draft.summary.slice(0, 240)
  const cardContent = { ...stack, gap: spacing.xl }

  // Stacked, so every field keeps its width inside the narrow editor column.
  const platformFields = <>
    <div style={stack}>
      <Select label="Platform" value={output.platform} onChange={event => changePlatform(event.target.value)}>
        {flyerPlatforms.map(platform => <option key={platform.id} value={platform.id}>{platform.label}</option>)}
        <option value="custom">Custom size</option>
      </Select>
      {platform && output.platform !== 'custom' && <Select label="Placement and size" value={output.size}
        onChange={event => onChange({ flyerOutput: { platform: platform.id, size: event.target.value } })}>
        {platform.sizes.map(size => <option key={size.id} value={size.id}>{size.label} · {size.width} × {size.height}</option>)}
      </Select>}
      {output.platform === 'custom' && <Select label="Use this flyer for" value={output.use} onChange={event => {
        const use = photoUses.find(option => option.value === event.target.value)
        if (use) onChange({ flyerOutput: { ...output, use: use.value } })
      }}>
        {photoUses.map(use => <option key={use.value} value={use.value}>{use.label}</option>)}
      </Select>}
    </div>
    {output.platform === 'custom' && <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: spacing.md }}>
      <Input label="Width (px)" type="number" min={minFlyerEdge} max={maxFlyerEdge} value={output.width || ''}
        onChange={event => onChange({ flyerOutput: { ...output, width: Number(event.target.value) } })} />
      <Input label="Height (px)" type="number" min={minFlyerEdge} max={maxFlyerEdge} value={output.height || ''}
        onChange={event => onChange({ flyerOutput: { ...output, height: Number(event.target.value) } })} />
    </div>}
    {!format && <p role="status" style={{ margin: 0 }}>Use 128 to 4,096 pixels per side, up to 16 million pixels.</p>}
  </>

  const photoControls = <>
    {photoError && <Notice variant="error">{photoError}</Notice>}
    {uploadingPhoto && <LoadingSkeleton label="Uploading photo" rows={1} />}
    {onUploadPhoto && <input ref={fileInput} type="file" hidden accept={photoTypes.join(',')} onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file && format) {
        setPhotoError('')
        void onUploadPhoto(file, format.use, onChange).catch(issue => setPhotoError(issue.message))
      }
    }} />}
    {draft.image && !uploadingPhoto && <>
      {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated photo thumbnail. */}
      <img className={styles.thumbnail} src={draft.image} alt={draft.imageAlt || ''} />
      {draft.imageFileName && <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>{draft.imageFileName}</span>}
    </>}
  </>

  const photoPanel = <DenseSectionPanel title="Photo" headingLevel="h2" contentStyle={cardContent} actions={<div style={actions}>
    {!draft.image && <Button variant="secondary" disabled={!!busy} onClick={onChoosePhoto}>Choose from library</Button>}
    {onUploadPhoto && <Button variant="secondary" disabled={!!busy || !format} onClick={() => fileInput.current?.click()}>{draft.image ? 'Replace photo' : 'Upload photo'}</Button>}
  </div>}>
    {photoControls}
  </DenseSectionPanel>

  const logoControls = <label style={actions}>
    <input type="checkbox" checked={draft.includeLogo !== false} onChange={event => onChange({ includeLogo: event.target.checked })} />
    Include school logo
  </label>

  const logoPanel = <DenseSectionPanel title="Logo" headingLevel="h2" contentStyle={stack}>
    {logoControls}
  </DenseSectionPanel>

  const copyFields = <>
    <Textarea label="Headline" rows={2} maxLength={100} value={headline}
      onChange={event => onChange(design ? { title: event.target.value, flyerHeadline: event.target.value } : { flyerHeadline: event.target.value })} />
    <Textarea label="Supporting text" rows={3} maxLength={240} value={supportingText}
      onChange={event => onChange(design ? { summary: event.target.value, flyerSupportingText: event.target.value } : { flyerSupportingText: event.target.value })} />
    {design && <Input label="Call to action (optional)" maxLength={140} value={draft.ctaLabel} onChange={event => onChange({ ctaLabel: event.target.value })} />}
  </>

  const contentControls = <>
    {copyFields}
    <Input label="Footer text (optional)" maxLength={140} value={draft.location} onChange={event => onChange({ location: event.target.value })} />
    <FlyerCopyPolish onBusyChange={setPolishing} tenant={tenant} copy={{ headline, supportingText, ctaLabel: draft.ctaLabel }} disabled={!!busy}
      onApply={copy => onChange({ title: copy.headline, flyerHeadline: copy.headline, summary: copy.supportingText,
        flyerSupportingText: copy.supportingText, ctaLabel: copy.ctaLabel })} />
  </>

  if (!design) {
    const details = <>
      {platformFields}
      <Disclosure summary="Customize styling">
        <div style={{ ...stack, paddingBlock: spacing.sm }}>
          <Select label="Layout" value={draft.designId ?? eventThemes[0].id} onChange={event => onChange({ designId: event.target.value as EventTheme })}>
            {eventThemes.map(theme => <option key={theme.id} value={theme.id}>{theme.label}</option>)}
          </Select>
          <FieldGrid>
            <Select label="Composition" value={direction.composition}
              onChange={event => changeDirection('composition', event.target.value as FlyerDirection['composition'])}>
              {Object.entries(directionLabels.composition).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
            <Select label="Text panel" value={direction.panel}
              onChange={event => changeDirection('panel', event.target.value as FlyerDirection['panel'])}>
              {Object.entries(directionLabels.panel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </FieldGrid>
          <FieldGrid>
            <Select label="Headline emphasis" value={direction.headline}
              onChange={event => changeDirection('headline', event.target.value as FlyerDirection['headline'])}>
              {Object.entries(directionLabels.headline).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
            <Select label="Call-to-action styling" value={direction.cta}
              onChange={event => changeDirection('cta', event.target.value as FlyerDirection['cta'])}>
              {Object.entries(directionLabels.cta).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </FieldGrid>
        </div>
      </Disclosure>
    </>
    return <fieldset disabled={busy === 'compose'} style={{ ...stack, border: 0, padding: 0, margin: 0 }}>
      <FlyerTemplatePicker tenant={tenant} draft={draft} brand={brand} onChange={onChange} savedTemplates={savedTemplates} />
      <DenseSectionPanel title="Flyer details" contentStyle={stack}>{details}</DenseSectionPanel>
      {photoPanel}
      <DenseSectionPanel title="Content" contentStyle={stack}>{copyFields}
        <label style={actions}>
          <input type="checkbox" checked={draft.includeLogo !== false} onChange={event => onChange({ includeLogo: event.target.checked })} />
          Include school logo
        </label>
      </DenseSectionPanel>
      {error && <Notice variant="error">{error}</Notice>}
      {recover?.canPlace && <Button variant="secondary" onClick={() => void placeLogoOnSavedArtwork()}>Use the saved artwork</Button>}
{recover && !recover.canPlace && <a href={recover.master} target="_blank" rel="noreferrer">View the saved artwork</a>}
    </fieldset>
  }

  if (busy) return <GenerationStatus phase={phase} summary={summary} />

  if (!generated) return <fieldset disabled={uploadingPhoto} style={{ ...cardContent, border: 0, padding: 0, margin: 0 }}>
    <FlyerTemplatePicker tenant={tenant} draft={draft} brand={brand} onChange={onChange} savedTemplates={savedTemplates} />
    {!!studioPalettes(brand).length && <DenseSectionPanel title="Colors" headingLevel="h2" contentStyle={stack}>
      <div style={actions} role="group" aria-label="Palette combinations">
        {studioPalettes(brand).map(palette => {
          const selected = colorPreview.background.toUpperCase() === palette.background.toUpperCase() && colorPreview.accent.toUpperCase() === palette.accent.toUpperCase()
          return <ControlButton key={palette.name + palette.background} kind="toggle" selected={selected} aria-pressed={selected}
            onClick={() => onChange({ flyerBackgroundColor: palette.background, flyerAccentColor: palette.accent })}>
            <BrandSwatch name={`${palette.name} background`} hex={palette.background} />
            <BrandSwatch name={`${palette.name} accent`} hex={palette.accent} />{palette.name}
          </ControlButton>
        })}
      </div>
    </DenseSectionPanel>}
    <DenseSectionPanel title="Dimensions" headingLevel="h2" contentStyle={cardContent}>
      {platformFields}
    </DenseSectionPanel>
    {photoPanel}
    {logoPanel}
    <DenseSectionPanel title="Content" headingLevel="h2" contentStyle={cardContent}>
      {copyFields}
      <FlyerCopyPolish onBusyChange={setPolishing} tenant={tenant} copy={{ headline, supportingText, ctaLabel: draft.ctaLabel }} disabled={!!busy}
        onApply={copy => onChange({ title: copy.headline, flyerHeadline: copy.headline, summary: copy.supportingText,
          flyerSupportingText: copy.supportingText, ctaLabel: copy.ctaLabel })} />
    </DenseSectionPanel>
    {error && <Notice variant="error">{error}</Notice>}
    {recover?.canPlace && <Button variant="secondary" onClick={() => void placeLogoOnSavedArtwork()}>Use the saved artwork</Button>}
{recover && !recover.canPlace && <a href={recover.master} target="_blank" rel="noreferrer">View the saved artwork</a>}
    <Button size="lg" disabled={polishing || uploadingPhoto} onClick={() => {
      if (!draft.flyerTemplate || !format || !draft.image || !headline.trim()) {
        setError('Choose a template, a valid size, a photo, and add a headline before generating.'); return
      }
      void compose()
    }}>Generate</Button>
  </fieldset>

  const styleValue = refinement.style
  const spacingValue = refinement.spacing?.lineSpacing
  const paletteChoices = studioPalettes(brand)
  const paletteValue = refinement.palette
  const pending = !!summary || studioArtworkNeedsRegeneration(original)
  const chooseStyle = (value: number) => setRefinement(current => ({ ...current, style: current.style === value ? undefined : value }))
  const chooseSpacing = (typography: FlyerTypography) => setRefinement(current => ({ ...current,
    spacing: current.spacing?.lineSpacing === typography.lineSpacing ? undefined : { ...typography } }))
  const chooseFraming = (framing: StudioRefinement['framing']) => setRefinement(current => ({ ...current,
    framing: current.framing === framing ? undefined : framing }))
  const group = (label: string, controls: ReactNode) => <div style={{ ...stack, gap: spacing.xs }} role="group" aria-label={label}>
    <span style={typography.label} aria-hidden="true">{label}</span>
    <div style={actions}>{controls}</div>
  </div>
  const cancel = () => { if (!uploadingPhoto) resetPanel() }
  return <div style={{ ...stack, opacity: improving ? 0 : 1 }}>
    <LoadingButton size="lg" loading={approving} loadingLabel="Approving…" disabled={pending || uploadingPhoto}
      onClick={async () => {
        if (!pending && await onApprove?.(original)) { setPrevious(null); setStatus('') }
      }}>{approving ? 'Approving…' : 'Approve design'}</LoadingButton>
    <Button variant="secondary" size="lg" aria-haspopup="dialog" onClick={() => {
      setStatus(''); setRecover(null); setError(''); setImproving(true)
    }}>Refine</Button>
    {previous && <Button variant="ghost" size="sm" onClick={() => {
      onReplace(previous); setPrevious(null); resetPanel(); setStatus('Previous design restored.')
    }}>Restore previous</Button>}
    {pending && !error && !improving && <p role="status" style={hint}>Regenerate to include your changes.</p>}
    {error && <Notice variant="error">{error}</Notice>}
    {recover?.canPlace && <Button variant="secondary" onClick={() => void placeLogoOnSavedArtwork()}>Use the saved artwork</Button>}
    {recover && !recover.canPlace && <a href={recover.master} target="_blank" rel="noreferrer">View the saved artwork</a>}
    {status === 'Previous design restored.' ? <div role="status"><Toast visible message={status} /></div>
      : status && <Notice variant="warning">{status}</Notice>}
    <SlidePanel isOpen={improving} onClose={cancel} width={mobile ? '100%' : 'min(40vw, 26rem)'} overlayOpacity={0.08}>
      <SlidePanelHeader title="What do you want to improve?" onClose={cancel} />
      <SlidePanelContent density="compact" tone="default" style={{ overflowWrap: 'anywhere' }}>
        <SectionTitle as="h3" variant="card">Look and feel</SectionTitle>
        {group('Style', flyerStylePresets.map(preset => <ControlButton key={preset.id} kind="toggle" selected={styleValue === preset.value}
          aria-pressed={styleValue === preset.value} onClick={() => chooseStyle(preset.value)}>{preset.label}</ControlButton>))}
        {group('Spacing', flyerSpacingPresets.map(preset => <ControlButton key={preset.id} kind="toggle" selected={spacingValue === preset.typography.lineSpacing}
          aria-pressed={spacingValue === preset.typography.lineSpacing}
          onClick={() => chooseSpacing(preset.typography)}>{preset.label}</ControlButton>))}
        {!!paletteChoices.length && group('Colors', paletteChoices.map(palette => {
          const selected = paletteValue?.background.toUpperCase() === palette.background.toUpperCase() &&
            paletteValue?.accent.toUpperCase() === palette.accent.toUpperCase()
          return <ControlButton key={palette.name + palette.background} kind="toggle" selected={selected} aria-pressed={selected}
             onClick={() => setRefinement(current => ({ ...current,
              palette: selected ? undefined : { ...palette } }))}>
            <BrandSwatch name={`${palette.name} background`} hex={palette.background} />
            <BrandSwatch name={`${palette.name} accent`} hex={palette.accent} />{palette.name}
          </ControlButton>
        }))}
        <SectionTitle as="h3" variant="card">Photo</SectionTitle>
        {group('Photo framing', photoFramingPresets.map(preset => <ControlButton key={preset.id} kind="toggle" selected={refinement.framing === preset.id}
          aria-pressed={refinement.framing === preset.id}
          onClick={() => chooseFraming(preset.id)}>{preset.label}</ControlButton>))}
        <Disclosure summary="Change photo"><div style={{ ...stack, paddingBlock: spacing.sm }}>
          {!draft.image && <Button variant="secondary" onClick={onChoosePhoto}>Choose from library</Button>}
          {onUploadPhoto && <LoadingButton variant="secondary" loading={uploadingPhoto} loadingLabel="Uploading…" disabled={!format}
            onClick={() => fileInput.current?.click()}>{uploadingPhoto ? 'Uploading…' : 'Replace photo'}</LoadingButton>}
          {photoControls}
        </div></Disclosure>
        <Disclosure summary="Wording"><div style={{ ...stack, paddingBlock: spacing.sm }}>{contentControls}</div></Disclosure>
        <SectionTitle as="h3" variant="card">Layout and branding</SectionTitle>
        <Disclosure summary="Template"><div style={{ ...stack, paddingBlock: spacing.sm }}>
          <div className={styles.selectedTemplate}>
            {selectedTemplate && <div className={styles.selectedTemplateThumb} aria-hidden="true">
              <TemplateThumbnail choice={selectedTemplate} draft={draft} brand={brand} tenant={tenant} />
            </div>}
            <span>{templateName}</span>
          </div>
          <div style={actions}><Button variant="secondary" size="sm" disabled={!!busy}
            onClick={() => setChoosingTemplate(current => !current)}>{choosingTemplate ? 'Keep template' : 'Change'}</Button></div>
          {choosingTemplate && <FlyerTemplatePicker tenant={tenant} draft={{ ...draft, flyerTemplate: undefined }} brand={brand} savedTemplates={savedTemplates}
            onChange={settings => { onChange({ flyerTemplate: settings.flyerTemplate }); setChoosingTemplate(false) }} />}
        </div></Disclosure>
        <Disclosure summary="Logo"><Checkbox label="Include school logo" checked={draft.includeLogo !== false}
          onChange={event => onChange({ includeLogo: event.target.checked })} /></Disclosure>
        <Textarea label="Anything else? (optional)" rows={2} maxLength={maxRefinementPrompt} value={designPrompt}
          onChange={event => setDesignPrompt(event.target.value)} />
      </SlidePanelContent>
      <SlidePanelActionBar isMobile={mobile}>
        <div style={{ ...stack, width: '100%', overflowWrap: 'anywhere' }}>
          {summary && <p role="status" style={hint}>{summary}</p>}
          {tooLong && <Notice variant="error">Shorten your note by {request.prompt.length - maxRefinementPrompt} characters.</Notice>}
          {!headline.trim() && <Notice variant="error">Add a headline.</Notice>}
          <div style={actions}>
            <Button disabled={!pending || polishing || uploadingPhoto || tooLong || !format || !headline.trim() || !draft.image || !draft.flyerTemplate}
              onClick={() => void compose()}>Regenerate</Button>
            <Button variant="ghost" disabled={uploadingPhoto} onClick={cancel}>Cancel</Button>
          </div>
        </div>
      </SlidePanelActionBar>
    </SlidePanel>
  </div>
}

function GenerationStatus({ phase, summary }: { phase: string; summary: string }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])
  return <div style={stack}>
    <div role="status" style={stack}>
      <LoadingButton loading loadingLabel={phase} size="lg">{phase}</LoadingButton>
      {summary && <p style={hint}>{summary}</p>}
    </div>
    <span role="timer" style={{ ...hint, fontVariantNumeric: 'tabular-nums' }}>{seconds}s elapsed</span>
  </div>
}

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
import { Tabs } from '@/components/ui/Tabs'
import StudentPhotoPicker from './StudentPhotoPicker'
import { PalettePicker, RefinementComposer } from './RefinementComposer'
import FlyerTemplatePicker from './FlyerTemplatePicker'
import { flyerColors } from './FlyerCanvas'
import { eventThemes, type EventTheme, type StudioDraft } from '@/lib/content-studio'
import { defaultFlyerDirection, type FlyerDirection } from '@/lib/flyer-direction'
import { defaultFlyerOutput, flyerFormat, flyerPlatforms, maxFlyerEdge, minFlyerEdge } from '@/lib/flyer-formats'
import { flyerRequestUrl } from '@/lib/headliner-flyer'
import { flyerTemplates, isFlyerTemplate } from '@/lib/flyer-templates'
import { artworkRestorePoint, compositionChanges, hasGeneratedDesign, studioPalettes, studioArtworkBrief, studioArtworkNeedsRegeneration } from '@/lib/studio-composition'
import { studioPaletteChoices, emptyRefinement, logoSizeOf, logoSizes, refinementRequest, type StudioRefinement } from '@/lib/studio-refinement'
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

export default function EventFlyerEditor({ draft: original, tenant, brand, onChange: update, onReplace, approving, onPreview, onChoosePhoto, onUploadPhoto, onStatus, savedTemplates, uploadingPhoto = false, onGenerating, onApprove, onRefining }: {
  draft: StudioDraft
  tenant: string
  brand?: BrandContext
  onChange: (changes: Partial<StudioDraft>) => void
  onPreview: (image: string | null) => void
  onChoosePhoto: () => void
  onStatus: (message: string) => void
  savedTemplates?: StudioDraft[]
  uploadingPhoto?: boolean
  onRefining: (open: boolean) => void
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
  const [section, setSection] = useState<string>()
  const [library, setLibrary] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  // A rejected layout keeps its saved master, so the logo can be placed without paying again.
  const [markedImages, setMarkedImages] = useState<Set<string>>(() => new Set())
  const [recover, setRecover] = useState<{ master: string; canPlace: boolean; strayMark: boolean; attempt?: string; raw?: string } | null>(null)
  // The first result offers Approve design or Refine. Refining builds the next request from
  // presets and free text; nothing is generated until Regenerate is pressed.
  const [improving, setImproving] = useState(false)
  useEffect(() => {
    onRefining(improving)
    return () => onRefining(false)
  }, [improving, onRefining])
  const [refinement, setRefinement] = useState<StudioRefinement>(emptyRefinement)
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
    setSection(undefined)
    setLibrary(false)
    setRefinement(emptyRefinement)
    setEdits({})
    setPhotoError('')
    setRecover(null)
    setError('')
  }
  const refinementInput = { ...refinement, palette: studioPaletteChoices(brand).find(option => option.key === draft.studioPaletteKey) }
  const request = refinementRequest(draft, refinementInput, generated ? original : undefined)
  const { pending, logoOnly } = request
  const summary = [...refinement.active, refinement.color, refinement.notes.trim().slice(0, 90)].filter(Boolean).join(' · ')
  const templateName = draft.flyerTemplate
    ? isFlyerTemplate(draft.flyerTemplate) ? flyerTemplates[draft.flyerTemplate].name
      : savedTemplates?.find(template => template.id === draft.flyerTemplate)?.title
    : undefined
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

  const acceptArtwork = async (result: { image: string; logoReserve?: number; reviewTopEdge?: boolean; master?: string; raw?: string; attempt?: string }) => {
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
    if (result.reviewTopEdge === true) setMarkedImages(current => new Set(current).add(asset.url))
    const next = draft
    const prior = studioArtworkNeedsRegeneration(original) ? artworkRestorePoint(original) : original
    setPrevious(generated && prior ? { ...original, ...prior } : null)
    onReplace({ ...next, designReview: 'draft', ...(typeof result.logoReserve === 'number' ? { logoReserve: result.logoReserve } : {}), artworkImage: asset.url, artworkMaster: result.master ?? undefined, artworkRaw: result.raw ?? undefined,
      artworkAttempt: typeof result.attempt === 'string' ? result.attempt : undefined,
      artworkBrief: studioArtworkBrief(next), flyerGenerated: true })
    resetPanel()
  }

  const compose = async () => {
    if (busy || uploadingPhoto || polishing) return
    const initial = !generated
    setImproving(false)
    setRecover(null)
    setPhase(initial ? 'Creating your design…' : logoOnly ? 'Updating the logo…' : 'Refining your design…')
    setBusy('compose')
    onGenerating?.(true)
    setError('')
    setStatus('')
    onStatus('')
    try {
      if (design && draft.image) {
        if (logoOnly) {
          if (!original.artworkMaster || original.artworkMaster === original.artworkImage) {
            throw new Error('The logo-free artwork is unavailable. Your design is unchanged.')
          }
          const result = await send({ action: 'brand', master: original.artworkMaster, photo: original.image,
            includeLogo: draft.includeLogo, logoSize: logoSizeOf(draft), logoReserve: original.logoReserve, output })
          await acceptArtwork({ ...result, master: original.artworkMaster, raw: original.artworkRaw,
            attempt: original.artworkAttempt, reviewTopEdge: markedImages.has(original.artworkImage ?? '') })
          return
        }
        const result = await send({ action: 'artwork', current: request.current, prompt: request.prompt,
          permission: true, photo: draft.image, previous: request.previous, logoSize: draft.logoSize,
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
      setRefinement(emptyRefinement)
      setSection(undefined)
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
      const result = await send({ action: 'brand', master: recover.master, logoSize: draft.logoSize, output })
      await acceptArtwork({ ...result, master: recover.master, attempt: recover.attempt, raw: recover.raw,
        reviewTopEdge: recover.strayMark })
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
      <FlyerTemplatePicker placeholders={!design} tenant={tenant} draft={draft} brand={brand} onChange={onChange} savedTemplates={savedTemplates} />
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

  // The artwork carries the progress; the event flyer keeps its rail status.
  if (busy) return design ? <div aria-busy="true" /> : <GenerationStatus phase={phase} summary={summary} />

  if (!generated) return <fieldset disabled={uploadingPhoto} style={{ ...cardContent, border: 0, padding: 0, margin: 0 }}>
    {/* The template was chosen on the way in; the picker only reappears when asked for. */}
    {design && draft.flyerTemplate && !pickerOpen
      ? <div style={{ ...stack, gap: spacing.sm }}>
          <span style={typography.label}>Template</span>
          <div style={{ ...actions, justifyContent: 'space-between' }}>
            <span style={typography.body}>{templateName}</span>
            <Button size="sm" variant="secondary" onClick={() => setPickerOpen(true)}>Change template</Button>
          </div>
        </div>
      : <FlyerTemplatePicker placeholders={!design} tenant={tenant} draft={draft} brand={brand} savedTemplates={savedTemplates}
          onChange={settings => { onChange(settings); setPickerOpen(false) }} />}
    {design ? <PalettePicker brand={brand} selectedKey={draft.studioPaletteKey}
      onSelect={studioPaletteKey => onChange({ studioPaletteKey })} /> : !!studioPalettes(brand).length && <DenseSectionPanel title="Colors" headingLevel="h2" contentStyle={stack}>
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

  const row = (name: string, action: string, body: ReactNode, detail?: string) => {
    const expanded = section === name
    return <div style={{ ...stack, borderTop: `1px solid ${colors.borderLight}`, paddingBlock: spacing.sm }}>
      <div style={{ ...actions, alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={typography.bodySmall}>{name}</span>
        <Button size="sm" variant="ghost" aria-expanded={expanded} aria-controls={`studio-${name}`}
          onClick={() => setSection(expanded ? undefined : name)}>{action}</Button>
      </div>
      {detail && <span style={hint}>{detail}</span>}
      <div id={`studio-${name}`} hidden={!expanded}>{expanded && <div style={stack}>{body}</div>}</div>
    </div>
  }
  const selectTemplate = (settings: Partial<StudioDraft>) => {
    if (settings.flyerTemplate === original.flyerTemplate) {
      onChange({ flyerTemplate: original.flyerTemplate, designId: original.designId, flyerDirection: original.flyerDirection,
        imageLayout: original.imageLayout, flyerTypography: original.flyerTypography, flyerStyle: original.flyerStyle,
        flyerPhotoShare: original.flyerPhotoShare, flyerBackgroundColor: original.flyerBackgroundColor, flyerAccentColor: original.flyerAccentColor })
    } else {
      onChange({ ...settings, includeLogo: draft.includeLogo, flyerPhotoShare: undefined })
    }
    setSection(undefined)
  }
  const cancel = () => { if (!uploadingPhoto) resetPanel() }
  return <div style={{ ...stack, justifyItems: 'center', opacity: improving ? 0 : 1 }}>
    {original.artworkImage && markedImages.has(original.artworkImage) && <p role="status" style={hint}>
      Check the top edge for a small mark. If it looks right, you can approve this design.
    </p>}
    <div style={{ ...actions, justifyContent: 'center' }}>
      <Button variant="secondary" size="lg" aria-haspopup="dialog" onClick={() => {
        setStatus(''); setRecover(null); setError(''); setImproving(true)
      }}>Refine</Button>
      <LoadingButton size="lg" loading={approving} loadingLabel="Approving…" disabled={pending || uploadingPhoto}
        onClick={async () => {
          if (!pending && await onApprove?.(original)) { setPrevious(null); setStatus('') }
        }}>{approving ? 'Approving…' : 'Approve design'}</LoadingButton>
    </div>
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
      <SlidePanelHeader title="Refine design" onClose={cancel} />
      <SlidePanelContent density="compact" tone="default" style={{ overflowWrap: 'anywhere' }}>
        <RefinementComposer value={refinementInput} brand={brand} onChange={({ palette, ...changes }) => {
          setRefinement(changes)
          if (palette?.key !== refinementInput.palette?.key) onChange({ studioPaletteKey: palette?.key })
        }} />
        <div style={{ borderTop: `1px solid ${colors.border}` }}>
          {row('Content', 'Edit', contentControls)}
          {row('Photo', 'Replace', <>
            <div style={actions}>
              {onUploadPhoto && <LoadingButton loading={uploadingPhoto} loadingLabel="Uploading…" variant="secondary" disabled={!format}
                onClick={() => fileInput.current?.click()}>{uploadingPhoto ? 'Uploading…' : 'Upload photo'}</LoadingButton>}
              <Button variant="secondary" disabled={uploadingPhoto || !format} onClick={() => setLibrary(true)}>Choose from library</Button>
            </div>
            {photoControls}
          </>, draft.image !== original.image ? draft.imageFileName : undefined)}
          {row('Template', 'Change', <FlyerTemplatePicker inline tenant={tenant} draft={draft} brand={brand} savedTemplates={savedTemplates}
            onChange={selectTemplate} />, original.flyerTemplate !== draft.flyerTemplate ? templateName : undefined)}
          {row('Logo', 'Adjust', <>
            <Checkbox label="Include school logo" checked={draft.includeLogo !== false}
              onChange={event => onChange({ includeLogo: event.target.checked })} />
            {draft.includeLogo !== false && <Tabs compact variant="prominent" ariaLabel="Logo size" items={[...logoSizes]}
              activeKey={logoSizeOf(draft)} onChange={logoSize => onChange({ logoSize })} />}
          </>)}
        </div>
        {library && format && <StudentPhotoPicker tenant={tenant} portrait={false} keepFullFrame requestedUse={format.use}
          onClose={() => setLibrary(false)} onChoose={({ url, title }) => {
            onChange({ image: url, imageFileName: title, imageFileType: 'image/jpeg', imageAlt: '', flyerPhotoX: 50, flyerPhotoY: 50 })
            setPhotoError(''); setLibrary(false)
          }} />}
      </SlidePanelContent>
      <SlidePanelActionBar isMobile={mobile}>
        <div style={{ ...stack, width: '100%' }}>
          {!headline.trim() && <Notice variant="error">Add a headline.</Notice>}
          <div style={actions}>
            <Button disabled={!pending || polishing || uploadingPhoto || !format || !headline.trim() || !draft.image || !draft.flyerTemplate}
              onClick={() => void compose()}>Regenerate</Button>
            <Button variant="ghost" disabled={uploadingPhoto} onClick={cancel}>Cancel</Button>
          </div>
        </div>
      </SlidePanelActionBar>
    </SlidePanel>
  </div>
}

function GenerationStatus({ phase, summary }: { phase: string; summary: string }) {
  return <div role="status" style={stack}>
    <SectionTitle as="h2" variant="card">{phase}</SectionTitle>
    {summary && <p style={hint}>{summary}</p>}
  </div>
}

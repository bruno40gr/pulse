'use client'

import { useEffect, useRef, useState } from 'react'
import { brandColorFields, brandColorPattern, type BrandContext } from '@/lib/brand-portal'
import { BrandSwatch } from '@/components/settings/BrandWebsiteImport'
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
import FlyerTemplatePicker from './FlyerTemplatePicker'
import { flyerColors } from './FlyerCanvas'
import { eventThemes, type EventTheme, type StudioDraft } from '@/lib/content-studio'
import { defaultFlyerDirection, defaultFlyerStyle, flyerSpacingPresets, flyerStylePresets, type FlyerDirection } from '@/lib/flyer-direction'
import { defaultFlyerOutput, flyerFormat, flyerPlatforms, maxFlyerEdge, minFlyerEdge } from '@/lib/flyer-formats'
import { flyerRequestUrl } from '@/lib/headliner-flyer'
import { flyerTemplates, isFlyerTemplate } from '@/lib/flyer-templates'
import { compositionChanges, compositionState, hasGeneratedDesign, studioPalettes } from '@/lib/studio-composition'
import { photoCropId, photoTypes, photoUses, type PhotoUse } from '@/lib/student-photos'
import { colors, spacing, typography } from '@/lib/tokens'
import styles from './studio.module.css'

const stack = { display: 'grid', gap: spacing.md, minWidth: 0 }
const actions = { display: 'flex', flexWrap: 'wrap', gap: spacing.sm } as const

const directionLabels = {
  composition: { standard: 'Standard', 'photo-led': 'Photo-led' },
  panel: { brand: 'Brand primary color', light: 'Light brand color', dark: 'Dark brand color' },
  headline: { plain: 'Single color', 'accent-last-line': 'Accent the last line' },
  cta: { inline: 'Inline text', band: 'CTA band' },
} satisfies { [Key in keyof FlyerDirection]: Record<FlyerDirection[Key], string> }

type PhotoEdit = { attempt: string; image: string; allowedUses: PhotoUse[] }

export default function EventFlyerEditor({ draft, tenant, brand, onChange, onPreview, onChoosePhoto, onUploadPhoto, onStatus, savedTemplates, uploadingPhoto = false, onGenerating }: {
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
  onUploadPhoto?: (file: File, use: PhotoUse) => void
}) {
  const [editing, setEditing] = useState(false)
  const [description, setDescription] = useState('')
  const [permission, setPermission] = useState(false)
  const [edit, setEdit] = useState<PhotoEdit | null>(null)
  const [showEdit, setShowEdit] = useState(false)
  const [title, setTitle] = useState('')
  const [uses, setUses] = useState<PhotoUse[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<'edit' | 'save' | 'discard' | 'compose' | null>(null)
  const [designPrompt, setDesignPrompt] = useState('')
  const [error, setError] = useState('')
  const mounted = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const editRequest = useRef<{ requestId?: string; retryOf?: string }>({})
  const design = draft.kind === 'design'
  const generated = design && hasGeneratedDesign(draft)
  const palette = brand ? [...brandColorFields.map(({ key, label }) => ({ name: label, hex: brand.design[key] })),
    ...(brand.design.extraColors ?? [])].filter(({ hex }) => brandColorPattern.test(hex)) : []
  const paletteOptions = [...new Map(palette.map(color => [color.hex.toUpperCase(), color.name])).entries()]
  const colorOptions = (selected?: string) => <>
    {selected && !paletteOptions.some(([hex]) => hex === selected) && <option value={selected}>{selected}</option>}
    {paletteOptions.map(([hex, name]) => <option key={hex} value={hex}>{name} · {hex}</option>)}
  </>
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
  const managedPhoto = photoCropId(draft.image, tenant)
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
    const editing = body.action === 'edit'
    const identity = editing ? { requestId: editRequest.current.requestId ?? crypto.randomUUID(), retryOf: editRequest.current.retryOf } : undefined
    if (identity) editRequest.current = identity
    const response = await fetch(flyerRequestUrl(tenant), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, ...identity, draftId: draft.id, kind: draft.kind }),
    })
    const data = await response.json()
    if (editing) {
      if ((data.result === 'failed' || data.result === 'unknown') && typeof data.attemptId === 'string') editRequest.current = { retryOf: data.attemptId }
      else if (data.result !== 'pending' && response.status < 500) editRequest.current = {}
    }
    if (!mounted.current) throw new Error('The flyer editor has closed.')
    if (!response.ok) throw new Error(data.error)
    return data
  }

  const run = async (operation: NonNullable<typeof busy>, work: () => Promise<void>) => {
    if (busy) return
    setBusy(operation)
    if (operation === 'compose') onGenerating?.(true)
    setError('')
    onStatus('')
    try { await work() }
    catch (failure) { if (mounted.current) setError(failure instanceof Error ? failure.message : 'The flyer request could not finish.') }
    finally { if (mounted.current) { setBusy(null); if (operation === 'compose') onGenerating?.(false) } }
  }

  const editPhoto = () => run('edit', async () => {
    const result = await send({ action: 'edit', photo: draft.image, prompt: description, permission, overlay: draft.imageLayout === 'overlay', output })
    setEdit(result)
    setShowEdit(true)
    setTitle(`${draft.imageFileName || 'Student photo'} — edited`.slice(0, 120))
    setUses([])
    setNote('')
    onPreview(result.image)
  })

  // The prompt is optional: regenerating with it empty re-composes from the settings already chosen.
  const compose = () => run('compose', async () => {
    const result = await send({ action: 'compose', current: compositionState(draft), prompt: designPrompt,
      title: draft.flyerHeadline ?? draft.title, supportingText: draft.flyerSupportingText ?? draft.summary,
      location: draft.location, date: draft.date, time: draft.time, output, hasPhoto: !!draft.image })
    onChange({ ...compositionChanges(result.composition, draft), ...(design ? { flyerGenerated: true } : {}) })
    setDesignPrompt('')
  })

  const savePhoto = () => run('save', async () => {
    if (!edit) return
    const result = await send({ action: 'save-photo', attempt: edit.attempt, title, uses, note })
    if (result.url) onChange({ image: result.url, imageFileName: result.title, imageFileType: 'image/jpeg' })
    onPreview(null)
    setEdit(null)
    setShowEdit(false)
    setPermission(false)
    setEditing(false)
    onStatus(result.url ? 'Edited photo saved and placed in the flyer.' : 'Edited photo saved to Student photos for approval.')
  })

  const closeEdit = () => {
    onPreview(null)
    setEdit(null)
    setEditing(false)
    setPermission(false)
    setDescription('')
  }

  const discardEdit = () => run('discard', async () => {
    if (!edit) return
    await send({ action: 'discard-photo', attempt: edit.attempt })
    closeEdit()
  })

  const colorPreview = flyerColors(draft, brand)
  const background = colorPreview.background.toUpperCase()
  const templateBackground = savedTemplates?.find(template => template.id === draft.flyerTemplate)?.flyerBackgroundColor
  const headline = draft.flyerHeadline ?? draft.title.slice(0, 100)
  const supportingText = draft.flyerSupportingText ?? draft.summary.slice(0, 240)
  const cardContent = { ...stack, gap: spacing.xl }

  const platformFields = <>
    <FieldGrid>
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
    </FieldGrid>
    {output.platform === 'custom' && <FieldGrid>
      <Input label="Width (px)" type="number" min={minFlyerEdge} max={maxFlyerEdge} value={output.width || ''}
        onChange={event => onChange({ flyerOutput: { ...output, width: Number(event.target.value) } })} />
      <Input label="Height (px)" type="number" min={minFlyerEdge} max={maxFlyerEdge} value={output.height || ''}
        onChange={event => onChange({ flyerOutput: { ...output, height: Number(event.target.value) } })} />
    </FieldGrid>}
    {!format && <p role="status" style={{ margin: 0 }}>Use 128 to 4,096 pixels per side, up to 16 million pixels.</p>}
  </>

  const photoPanel = <DenseSectionPanel title="Photo" headingLevel="h2" contentStyle={cardContent} actions={<div style={actions}>
    {!draft.image && <Button variant="secondary" disabled={!!busy || !!edit} onClick={onChoosePhoto}>Choose from library</Button>}
    {onUploadPhoto && <Button variant="secondary" disabled={!!busy || !!edit || !format} onClick={() => fileInput.current?.click()}>{draft.image ? 'Replace photo' : 'Upload photo'}</Button>}
    {generated && managedPhoto && !editing && draft.image && <Button variant="secondary" disabled={!!busy || !!edit}
      onClick={() => { onStatus(''); setEditing(true) }}>Edit photo</Button>}
  </div>}>
    {uploadingPhoto && <LoadingSkeleton label="Uploading photo" rows={1} />}
    {onUploadPhoto && <input ref={fileInput} type="file" hidden accept={photoTypes.join(',')} onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file && format) onUploadPhoto(file, format.use)
    }} />}
    {draft.image && !uploadingPhoto && <>
      {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated photo thumbnail. */}
      <img className={styles.thumbnail} src={draft.image} alt={draft.imageAlt || ''} />
      {draft.imageFileName && <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>{draft.imageFileName}</span>}
      {!design && <Input label="Image description" maxLength={1000} value={draft.imageAlt} onChange={event => onChange({ imageAlt: event.target.value })} />}
    </>}
    {editing && <div style={stack}>
      {!edit && <>
        <Textarea label="How should the photo change?" rows={3} maxLength={600} value={description} disabled={!!busy}
          placeholder="Extend the ceiling and clear clutter behind the students." onChange={event => setDescription(event.target.value)} />
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: spacing.sm }}>
          <input type="checkbox" checked={permission} disabled={!!busy} onChange={event => setPermission(event.target.checked)} />
          I have permission to send this photo to OpenAI for this edit.
        </label>
        <div style={actions}>
          <Button disabled={!!busy || !permission || !description.trim()} onClick={() => void editPhoto()}>{busy === 'edit' ? 'Editing photo…' : 'Preview photo edit'}</Button>
          <Button variant="ghost" disabled={!!busy} onClick={closeEdit}>Cancel edit</Button>
        </div>
      </>}
      {edit && <>
        <div style={actions}>
          <Button variant="ghost" aria-pressed={!showEdit} onClick={() => { setShowEdit(false); onPreview(null) }}>Show original</Button>
          <Button variant="ghost" aria-pressed={showEdit} onClick={() => { setShowEdit(true); onPreview(edit.image) }}>Show photo edit</Button>
          <Button variant="ghost" onClick={() => document.getElementById('studio-live-preview')?.scrollIntoView({ block: 'start' })}>View flyer</Button>
        </div>
        <Input label="Edited photo name" maxLength={120} value={title} onChange={event => setTitle(event.target.value)} />
        <fieldset style={{ ...actions, border: 0, padding: 0, margin: 0 }}>
          <legend style={{ ...typography.label, marginBottom: spacing.sm }}>Approval for this version</legend>
          {photoUses.filter(use => edit.allowedUses.includes(use.value)).map(use => <label key={use.value} style={actions}>
            <input type="checkbox" checked={uses.includes(use.value)}
              onChange={event => setUses(event.target.checked ? [...uses, use.value] : uses.filter(value => value !== use.value))} />
            {use.label}
          </label>)}
        </fieldset>
        <Textarea label="Approval note (optional)" rows={2} maxLength={2000} value={note} onChange={event => setNote(event.target.value)} />
        <div style={actions}>
          <Button disabled={!!busy || !title.trim()} onClick={() => void savePhoto()}>{busy === 'save' ? 'Saving…' : uses.length ? 'Save and use edited photo' : 'Save edited photo for approval'}</Button>
          <Button variant="ghost" disabled={!!busy} onClick={() => void discardEdit()}>Discard edit</Button>
        </div>
      </>}
    </div>}
  </DenseSectionPanel>

  const copyFields = <>
    <Textarea label="Headline" rows={2} maxLength={100} value={headline}
      onChange={event => onChange(design ? { title: event.target.value, flyerHeadline: event.target.value } : { flyerHeadline: event.target.value })} />
    <Textarea label="Supporting text" rows={3} maxLength={240} value={supportingText}
      onChange={event => onChange(design ? { summary: event.target.value, flyerSupportingText: event.target.value } : { flyerSupportingText: event.target.value })} />
    {design && <Input label="Call to action (optional)" maxLength={140} value={draft.ctaLabel} onChange={event => onChange({ ctaLabel: event.target.value })} />}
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
      <FlyerTemplatePicker draft={draft} brand={brand} onChange={onChange} savedTemplates={savedTemplates} />
      <DenseSectionPanel title="Flyer details" contentStyle={stack}>{details}</DenseSectionPanel>
      {photoPanel}
      <DenseSectionPanel title="Content" contentStyle={stack}>{copyFields}
        <label style={actions}>
          <input type="checkbox" checked={draft.includeLogo !== false} onChange={event => onChange({ includeLogo: event.target.checked })} />
          Include school logo
        </label>
      </DenseSectionPanel>
      {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
    </fieldset>
  }

  if (!generated && busy === 'compose') return <fieldset disabled style={{ ...cardContent, border: 0, padding: 0, margin: 0 }}>
    <DenseSectionPanel title="Generating your design" headingLevel="h2" contentStyle={cardContent}>
      <LoadingSkeleton label="Generating your design" rows={2} variant="cards" />
      <p role="status" style={{ margin: 0, color: colors.textSecondary }}>Laying out your template, photo and copy.</p>
    </DenseSectionPanel>
  </fieldset>

  if (!generated) return <fieldset disabled={!!busy} style={{ ...cardContent, border: 0, padding: 0, margin: 0 }}>
    <FlyerTemplatePicker draft={draft} brand={brand} onChange={onChange} savedTemplates={savedTemplates} />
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
    <DenseSectionPanel title="Platform details" headingLevel="h2" contentStyle={cardContent}>{platformFields}</DenseSectionPanel>
    {photoPanel}
    <DenseSectionPanel title="Content" headingLevel="h2" contentStyle={cardContent}>
      {copyFields}
      <FlyerCopyPolish tenant={tenant} copy={{ headline, supportingText, ctaLabel: draft.ctaLabel }} disabled={!!busy || !!edit}
        onApply={copy => onChange({ title: copy.headline, flyerHeadline: copy.headline, summary: copy.supportingText,
          flyerSupportingText: copy.supportingText, ctaLabel: copy.ctaLabel })} />
      <label style={actions}>
        <input type="checkbox" checked={draft.includeLogo !== false} onChange={event => onChange({ includeLogo: event.target.checked })} />
        Include school logo
      </label>
    </DenseSectionPanel>
    {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
    <Button size="lg" disabled={!!busy || uploadingPhoto || !!edit} onClick={() => {
      if (!draft.flyerTemplate || !format || !draft.image || !headline.trim()) {
        setError('Choose a template, a valid size, a photo, and add a headline before generating.'); return
      }
      void compose()
    }}>{busy === 'compose' ? 'Generating…' : 'Generate'}</Button>
  </fieldset>

  return <fieldset disabled={busy === 'compose'} style={{ ...cardContent, border: 0, padding: 0, margin: 0 }}>
    {templateName && <DenseSectionPanel title="Template" headingLevel="h2" contentStyle={stack}>{templateName}</DenseSectionPanel>}
    {!!studioPalettes(brand).length && <DenseSectionPanel title="Colors" headingLevel="h2" contentStyle={stack}>
      <div style={actions} role="group" aria-label="Palette combinations">
        {studioPalettes(brand).map(palette => {
          const selected = colorPreview.background.toUpperCase() === palette.background.toUpperCase() && colorPreview.accent.toUpperCase() === palette.accent.toUpperCase()
          return <ControlButton key={palette.name + palette.background} kind="toggle" selected={selected} aria-pressed={selected}
            disabled={!!busy || !!edit} onClick={() => onChange({ flyerBackgroundColor: palette.background, flyerAccentColor: palette.accent })}>
            <BrandSwatch name={`${palette.name} background`} hex={palette.background} />
            <BrandSwatch name={`${palette.name} accent`} hex={palette.accent} />{palette.name}
          </ControlButton>
        })}
      </div>
    </DenseSectionPanel>}
    <DenseSectionPanel title="Manual styling" headingLevel="h2" contentStyle={cardContent}>
      <fieldset style={{ ...stack, border: 0, padding: 0, margin: 0 }}>
        <legend style={typography.label}>Art style</legend>
        <div style={actions}>
          {flyerStylePresets.map(preset => <Button key={preset.id} variant={draft.flyerStyle === preset.value || (draft.flyerStyle === undefined && preset.value === defaultFlyerStyle) ? 'primary' : 'secondary'}
            aria-pressed={draft.flyerStyle === preset.value} onClick={() => onChange({ flyerStyle: preset.value })}>{preset.label}</Button>)}
        </div>
      </fieldset>
      <fieldset style={{ ...stack, border: 0, padding: 0, margin: 0 }}>
        <legend style={typography.label}>Text spacing</legend>
        <div style={actions}>
          {flyerSpacingPresets.map(preset => {
            const current = draft.flyerTypography
            const selected = !!current && Object.entries(preset.typography).every(([key, value]) => current[key as keyof typeof current] === value)
            return <Button key={preset.id} variant={selected ? 'primary' : 'secondary'} aria-pressed={selected}
              onClick={() => onChange({ flyerTypography: { ...preset.typography } })}>{preset.label}</Button>
          })}
        </div>
        <label style={actions}><input type="checkbox" checked={direction.headline === 'accent-last-line'}
          onChange={event => changeDirection('headline', event.target.checked ? 'accent-last-line' : 'plain')} />Accent the last headline line</label>
        <label style={actions}><input type="checkbox" checked={direction.cta === 'band'}
          onChange={event => changeDirection('cta', event.target.checked ? 'band' : 'inline')} />Call to action in a footer band</label>
      </fieldset>
      <FieldGrid>
        <fieldset style={{ ...stack, border: 0, margin: 0, padding: 0 }}>
          <legend style={{ ...typography.label, marginBottom: spacing.sm }}>Background color</legend>
          <div style={actions}>
            {[...new Map([[background, 'Current background'], ...paletteOptions])].map(([hex, label]) =>
              <ControlButton key={hex} type="button" kind="swatch" swatchColor={hex} selected={background === hex}
                aria-pressed={background === hex} title={`${label} · ${hex}`} aria-label={`Background: ${label} ${hex}`}
                onClick={() => { if (background !== hex) onChange({ flyerBackgroundColor: hex }) }} />)}
          </div>
          <div style={actions}><span style={typography.bodySmall}>{background}</span>
            {draft.flyerBackgroundColor !== templateBackground &&
              <Button size="sm" variant="ghost" onClick={() => onChange({ flyerBackgroundColor: templateBackground })}>Reset</Button>}
          </div>
        </fieldset>
        <div style={stack}><Select label="Accent color" value={draft.flyerAccentColor ?? ''} onChange={event => onChange({ flyerAccentColor: event.target.value || undefined })}>
          <option value="">Brand accent</option>
          {colorOptions(draft.flyerAccentColor)}
        </Select>
          <div style={actions}><BrandSwatch name="Accent color" hex={colorPreview.accent} />{colorPreview.accent}</div>
        </div>
      </FieldGrid>
    </DenseSectionPanel>
    <DenseSectionPanel title="Details" headingLevel="h2" contentStyle={cardContent}>
      <Disclosure summary="Edit platform details"><div style={{ ...stack, paddingBlock: spacing.sm }}>{platformFields}</div></Disclosure>
    </DenseSectionPanel>
    {photoPanel}
    <DenseSectionPanel title="Content" headingLevel="h2" contentStyle={cardContent}>
      {copyFields}
      <Input label="Footer text (optional)" maxLength={140} value={draft.location} onChange={event => onChange({ location: event.target.value })} />
      <Input label="Alt text" maxLength={1000} value={draft.imageAlt} onChange={event => onChange({ imageAlt: event.target.value })} />
      <FlyerCopyPolish tenant={tenant} copy={{ headline, supportingText, ctaLabel: draft.ctaLabel }} disabled={!!busy || !!edit}
        onApply={copy => onChange({ title: copy.headline, flyerHeadline: copy.headline, summary: copy.supportingText,
          flyerSupportingText: copy.supportingText, ctaLabel: copy.ctaLabel })} />
      <label style={actions}>
        <input type="checkbox" checked={draft.includeLogo !== false} onChange={event => onChange({ includeLogo: event.target.checked })} />
        Include school logo
      </label>
    </DenseSectionPanel>
    <Textarea label="What should change? (optional)" rows={3} maxLength={1000} value={designPrompt} disabled={!!busy || !!edit}
      onChange={event => setDesignPrompt(event.target.value)} />
    {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
    <Button size="lg" disabled={!!busy || !!edit || !format || !headline.trim()} onClick={() => void compose()}>
      {busy === 'compose' ? 'Regenerating…' : 'Regenerate'}
    </Button>
  </fieldset>
}

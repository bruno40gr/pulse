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
import { compositionChanges, compositionState, hasGeneratedDesign, studioPalettes, studioArtworkBrief, studioArtworkNeedsRegeneration } from '@/lib/studio-composition'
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

/** Manual styling is a set of instructions for the next regenerate, not an instant style edit. */
type Styling = { artStyle: number; spacing: string; background?: string; accent?: string; accentLastLine: boolean }

const matchedSpacing = (draft: StudioDraft) => flyerSpacingPresets.find(preset =>
  !!draft.flyerTypography && Object.entries(preset.typography).every(([key, value]) => draft.flyerTypography?.[key as keyof NonNullable<StudioDraft['flyerTypography']>] === value))?.id ?? 'balanced'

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
  const [busy, setBusy] = useState<'compose' | null>(null)
  const [designPrompt, setDesignPrompt] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [choosingTemplate, setChoosingTemplate] = useState(false)
  const [styling, setStyling] = useState<Styling>(() => ({ artStyle: draft.flyerStyle ?? defaultFlyerStyle,
    spacing: matchedSpacing(draft), background: draft.flyerBackgroundColor, accent: draft.flyerAccentColor,
    accentLastLine: (draft.flyerDirection ?? defaultFlyerDirection).headline === 'accent-last-line' }))
  const mounted = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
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
    if (!response.ok) throw new Error(data.error)
    return data
  }

  /** Only the styling the user actually changed is forced, so AI keeps the rest. */
  const appliedStyling = (current: StudioDraft): Partial<StudioDraft> => {
    const applied: Partial<StudioDraft> = {}
    if (styling.artStyle !== (current.flyerStyle ?? defaultFlyerStyle)) applied.flyerStyle = styling.artStyle
    const preset = flyerSpacingPresets.find(item => item.id === styling.spacing)
    if (preset && preset.id !== matchedSpacing(current)) applied.flyerTypography = { ...preset.typography }
    const background = styling.background?.toUpperCase(), accent = styling.accent?.toUpperCase()
    if (background && background !== (current.flyerBackgroundColor ?? '').toUpperCase()) applied.flyerBackgroundColor = styling.background
    if (accent && accent !== (current.flyerAccentColor ?? '').toUpperCase()) applied.flyerAccentColor = styling.accent
    const accentLastLine = (current.flyerDirection ?? defaultFlyerDirection).headline === 'accent-last-line'
    if (styling.accentLastLine !== accentLastLine) {
      applied.flyerDirection = { ...(current.flyerDirection ?? defaultFlyerDirection),
        headline: styling.accentLastLine ? 'accent-last-line' : 'plain' }
    }
    return applied
  }

  /** Manual styling reads as plain instructions, so the same regenerate applies it. */
  const stylingRequests = (current: StudioDraft) => {
    const requests: string[] = []
    const artStyle = flyerStylePresets.find(preset => preset.value === styling.artStyle)?.label
    if (artStyle && styling.artStyle !== (current.flyerStyle ?? defaultFlyerStyle)) requests.push(`Use the ${artStyle.toLowerCase()} art style.`)
    const preset = flyerSpacingPresets.find(item => item.id === styling.spacing)
    if (preset && preset.id !== matchedSpacing(current)) requests.push(`Set the text spacing to the ${preset.label.toLowerCase()} preset.`)
    const background = styling.background?.toUpperCase(), accent = styling.accent?.toUpperCase()
    if (background && background !== (current.flyerBackgroundColor ?? '').toUpperCase()) requests.push(`Use ${background} as the background colour.`)
    if (accent && accent !== (current.flyerAccentColor ?? '').toUpperCase()) requests.push(`Use ${accent} as the accent colour.`)
    if (styling.accentLastLine !== ((current.flyerDirection ?? defaultFlyerDirection).headline === 'accent-last-line')) {
      requests.push(styling.accentLastLine ? 'Set the headline in uppercase with only its last line in the accent colour.' : 'Set the headline in one colour without an accented last line.')
    }
    return requests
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

  const compose = async (options: { changes?: Partial<StudioDraft>; instruction?: string } = {}) => {
    if (busy) return
    const initial = !generated
    const effective = { ...draft, ...options.changes }
    const request = [designPrompt.trim(), ...stylingRequests(effective), options.instruction ?? ''].filter(Boolean).join(' ')
    // A first Generate always composes; only a regenerate needs something to act on.
    if (!request && generated && !effective.artworkImage) {
      setError('Describe a change or adjust the manual styling, then regenerate.')
      return
    }
    setBusy('compose')
    onGenerating?.(true)
    setError('')
    setStatus('')
    onStatus('')
    try {
      if (design && effective.image) {
        const result = await send({ action: 'artwork', current: compositionState(effective), prompt: request,
          permission: true, photo: effective.image, previous: initial || (options.changes?.flyerTemplate && options.changes.flyerTemplate !== draft.flyerTemplate) ? undefined : effective.artworkImage,
          templateId: effective.flyerTemplate, includeLogo: effective.includeLogo, title: effective.flyerHeadline ?? effective.title,
          supportingText: effective.flyerSupportingText ?? effective.summary, cta: effective.ctaLabel,
          location: effective.location, output })
        if (typeof result.image !== 'string' || !result.image.startsWith('data:image/jpeg;base64,')) throw new Error('The generated artwork is unavailable.')
        const bytes = await fetch(result.image).then(response => response.blob())
        const crop = photoCropId(effective.image, tenant)
        const upload = await fetch(`/api/website-content/assets?tenant=${tenant}`, {
          method: 'POST', body: bytes, headers: { 'Content-Type': bytes.type, 'x-studio-photo-use': format?.use ?? 'website', ...(crop ? { 'x-studio-photo-crop': crop } : {}) },
        })
        const asset = await upload.json()
        if (!upload.ok) throw new Error(asset.error || 'The artwork could not be saved.')
        const next = { ...effective, ...appliedStyling(effective), artworkImage: asset.url, flyerGenerated: true }
        onChange({ ...options.changes, ...appliedStyling(effective), artworkImage: asset.url,
          artworkBrief: studioArtworkBrief(next), flyerGenerated: true })
        setStatus(initial ? 'Your design is ready.' : 'Artwork regenerated.')
        setDesignPrompt('')
        setChoosingTemplate(false)
        return
      }
      const result = await send({ action: 'compose', current: compositionState(effective), prompt: request,
        photo: effective.image || undefined, canvas: { width: format?.width ?? 0, height: format?.height ?? 0 },
        title: effective.flyerHeadline ?? effective.title, supportingText: effective.flyerSupportingText ?? effective.summary,
        location: effective.location, date: effective.date, time: effective.time, output, hasPhoto: !!effective.image })
      const changes = compositionChanges(result.composition, effective)
      onChange({ ...options.changes, ...changes, ...appliedStyling(effective), flyerGenerated: true })
      setStatus(initial ? 'Your design is ready.' : describeChanges(result.composition ?? {}))
      setDesignPrompt('')
      setChoosingTemplate(false)
      const photoChange = typeof result.composition?.photoChange === 'string' ? result.composition.photoChange.trim() : ''
      if (photoChange && effective.image) await changePhoto(photoChange)
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'The design could not be regenerated.')
    } finally {
      if (mounted.current) { setBusy(null); onGenerating?.(false) }
    }
  }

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
    {!draft.image && <Button variant="secondary" disabled={!!busy} onClick={onChoosePhoto}>Choose from library</Button>}
    {onUploadPhoto && <Button variant="secondary" disabled={!!busy || !format} onClick={() => fileInput.current?.click()}>{draft.image ? 'Replace photo' : 'Upload photo'}</Button>}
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
    </>}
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
      <FlyerTemplatePicker tenant={tenant} draft={draft} brand={brand} onChange={onChange} savedTemplates={savedTemplates} />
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
    <DenseSectionPanel title="Platform details" headingLevel="h2" contentStyle={cardContent}>{platformFields}</DenseSectionPanel>
    {photoPanel}
    <DenseSectionPanel title="Content" headingLevel="h2" contentStyle={cardContent}>
      {copyFields}
      <FlyerCopyPolish tenant={tenant} copy={{ headline, supportingText, ctaLabel: draft.ctaLabel }} disabled={!!busy}
        onApply={copy => onChange({ title: copy.headline, flyerHeadline: copy.headline, summary: copy.supportingText,
          flyerSupportingText: copy.supportingText, ctaLabel: copy.ctaLabel })} />
      <label style={actions}>
        <input type="checkbox" checked={draft.includeLogo !== false} onChange={event => onChange({ includeLogo: event.target.checked })} />
        Include school logo
      </label>
    </DenseSectionPanel>
    {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
    <Button size="lg" disabled={!!busy || uploadingPhoto} onClick={() => {
      if (!draft.flyerTemplate || !format || !draft.image || !headline.trim()) {
        setError('Choose a template, a valid size, a photo, and add a headline before generating.'); return
      }
      void compose({ instruction: '' })
    }}>{busy === 'compose' ? 'Generating…' : 'Generate'}</Button>
  </fieldset>

  return <fieldset disabled={busy === 'compose'} style={{ ...cardContent, border: 0, padding: 0, margin: 0 }}>
    <DenseSectionPanel title="Template" headingLevel="h2" contentStyle={stack} actions={<Button variant="secondary" disabled={!!busy}
      onClick={() => setChoosingTemplate(current => !current)}>{choosingTemplate ? 'Cancel' : 'Change template'}</Button>}>
      <span>{templateName}</span>
      <p style={hint}>Changing the template regenerates the design.</p>
      {choosingTemplate && <FlyerTemplatePicker tenant={tenant} draft={{ ...draft, flyerTemplate: undefined }} brand={brand} savedTemplates={savedTemplates}
        onChange={settings => void compose({ changes: settings, instruction: 'Lay the design out in the newly chosen template.' })} />}
    </DenseSectionPanel>
    <DenseSectionPanel title="Details" headingLevel="h2" contentStyle={cardContent}>
      <Disclosure summary="Platform details"><div style={{ ...stack, paddingBlock: spacing.sm }}>{platformFields}</div></Disclosure>
    </DenseSectionPanel>
    <DenseSectionPanel title="Manual styling" headingLevel="h2" contentStyle={cardContent}>
      <p style={hint}>Applied when you regenerate.</p>
      <fieldset style={{ ...stack, border: 0, padding: 0, margin: 0 }}>
        <legend style={typography.label}>Art style</legend>
        <div style={actions}>
          {flyerStylePresets.map(preset => <Button key={preset.id} variant={styling.artStyle === preset.value ? 'primary' : 'secondary'}
            aria-pressed={styling.artStyle === preset.value} onClick={() => setStyling(current => ({ ...current, artStyle: preset.value }))}>{preset.label}</Button>)}
        </div>
      </fieldset>
      <fieldset style={{ ...stack, border: 0, padding: 0, margin: 0 }}>
        <legend style={typography.label}>Text spacing</legend>
        <div style={actions}>
          {flyerSpacingPresets.map(preset => <Button key={preset.id} variant={styling.spacing === preset.id ? 'primary' : 'secondary'}
            aria-pressed={styling.spacing === preset.id} onClick={() => setStyling(current => ({ ...current, spacing: preset.id }))}>{preset.label}</Button>)}
        </div>
        <label style={actions}><input type="checkbox" checked={styling.accentLastLine}
          onChange={event => setStyling(current => ({ ...current, accentLastLine: event.target.checked }))} />Uppercase headline with the last line in the accent colour</label>
      </fieldset>
      <FieldGrid>
        <fieldset style={{ ...stack, border: 0, margin: 0, padding: 0 }}>
          <legend style={{ ...typography.label, marginBottom: spacing.sm }}>Background colour</legend>
          <div style={actions}>
            {[...new Map([[background, 'Current background'], ...paletteOptions])].map(([hex, label]) =>
              <ControlButton key={hex} type="button" kind="swatch" swatchColor={hex} selected={(styling.background ?? background).toUpperCase() === hex}
                aria-pressed={(styling.background ?? background).toUpperCase() === hex} title={`${label} · ${hex}`} aria-label={`Background: ${label} ${hex}`}
                onClick={() => setStyling(current => ({ ...current, background: hex }))} />)}
          </div>
          <div style={actions}><span style={typography.bodySmall}>{(styling.background ?? background).toUpperCase()}</span>
            {draft.flyerBackgroundColor !== templateBackground &&
              <Button size="sm" variant="ghost" onClick={() => setStyling(current => ({ ...current, background: templateBackground }))}>Reset</Button>}
          </div>
        </fieldset>
        <div style={stack}><Select label="Accent colour" value={styling.accent ?? ''} onChange={event => setStyling(current => ({ ...current, accent: event.target.value || undefined }))}>
          <option value="">{`Brand accent · ${colorPreview.accent}`}</option>
          {colorOptions(styling.accent)}
        </Select>
          <div style={actions}><BrandSwatch name="Accent colour" hex={styling.accent ?? colorPreview.accent} />{(styling.accent ?? colorPreview.accent).toUpperCase()}</div>
        </div>
      </FieldGrid>
    </DenseSectionPanel>
    {photoPanel}
    <DenseSectionPanel title="Content" headingLevel="h2" contentStyle={cardContent}>
      {copyFields}
      <Input label="Footer text (optional)" maxLength={140} value={draft.location} onChange={event => onChange({ location: event.target.value })} />
      <FlyerCopyPolish tenant={tenant} copy={{ headline, supportingText, ctaLabel: draft.ctaLabel }} disabled={!!busy}
        onApply={copy => onChange({ title: copy.headline, flyerHeadline: copy.headline, summary: copy.supportingText,
          flyerSupportingText: copy.supportingText, ctaLabel: copy.ctaLabel })} />
      <label style={actions}>
        <input type="checkbox" checked={draft.includeLogo !== false} onChange={event => onChange({ includeLogo: event.target.checked })} />
        Include school logo
      </label>
    </DenseSectionPanel>
    {studioArtworkNeedsRegeneration(draft) && <p role="status" style={hint}>Regenerate to include your latest changes.</p>}
    <Textarea label="What should change? (optional)" rows={3} maxLength={1000} value={designPrompt} disabled={!!busy}
      onChange={event => setDesignPrompt(event.target.value)} />
    {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
    {status && <p role="status" style={{ margin: 0 }}>{status}</p>}
    <Button size="lg" disabled={!!busy || !format || !headline.trim()} onClick={() => void compose()}>
      {busy === 'compose' ? 'Regenerating…' : 'Regenerate'}
    </Button>
  </fieldset>
}

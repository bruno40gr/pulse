'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { Disclosure } from '@/components/ui/Disclosure'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { eventThemes, eventTreatment, type EventTheme, type StudioDraft } from '@/lib/content-studio'
import { defaultFlyerOutput, flyerFormat, flyerPlatforms, minFlyerEdge, maxFlyerEdge } from '@/lib/flyer-formats'
import type { HeadlinerAiOperation } from '@/lib/headliner-ai-usage'
import { defaultFlyerDirection, type FlyerDirection } from '@/lib/flyer-direction'
import { flyerRequestUrl, type FlyerSuggestion } from '@/lib/headliner-flyer'
import { photoCropId, photoUses, type PhotoUse } from '@/lib/student-photos'
import { colors, spacing, typography } from '@/lib/tokens'

const stack = { display: 'grid', gap: spacing.md, minWidth: 0 }
const actions = { display: 'flex', flexWrap: 'wrap', gap: spacing.sm } as const

const directionLabels = {
  composition: { standard: 'Current layout', 'photo-led': 'Photo-led' },
  panel: { brand: 'Brand primary color', light: 'Light brand color', dark: 'Dark brand color' },
  headline: { plain: 'Single color', 'accent-last-line': 'Accent the last line' },
  cta: { inline: 'Inline text', band: 'CTA band' },
} satisfies { [Key in keyof FlyerDirection]: Record<FlyerDirection[Key], string> }

type PhotoEdit = { attempt: string; image: string; allowedUses: PhotoUse[] }

export default function EventFlyerEditor({ draft, tenant, onChange, onPreview, onChoosePhoto, onStatus }: {
  draft: StudioDraft
  tenant: string
  onChange: (changes: Partial<StudioDraft>) => void
  onPreview: (image: string | null) => void
  onChoosePhoto: () => void
  onStatus: (message: string) => void
}) {
  const [suggestion, setSuggestion] = useState<FlyerSuggestion | null>(null)
  const [editing, setEditing] = useState(false)
  const [description, setDescription] = useState('')
  const [permission, setPermission] = useState(false)
  const [edit, setEdit] = useState<PhotoEdit | null>(null)
  const [showEdit, setShowEdit] = useState(false)
  const [title, setTitle] = useState('')
  const [uses, setUses] = useState<PhotoUse[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<'suggest' | 'edit' | 'save' | 'discard' | null>(null)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  const aiRequests = useRef<Partial<Record<HeadlinerAiOperation, { requestId?: string; retryOf?: string }>>>({})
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
    const operation = body.action === 'suggest' || body.action === 'edit' ? body.action : null
    let requestIdentity
    if (operation) {
      const existing = aiRequests.current[operation]
      requestIdentity = { requestId: existing?.requestId ?? crypto.randomUUID(), retryOf: existing?.retryOf }
      aiRequests.current[operation] = requestIdentity
    }
    const response = await fetch(flyerRequestUrl(tenant), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, ...requestIdentity, draftId: draft.id, kind: draft.kind }),
    })
    const data = await response.json()
    if (operation) {
      if ((data.result === 'failed' || data.result === 'unknown') && typeof data.attemptId === 'string') aiRequests.current[operation] = { retryOf: data.attemptId }
      else if (data.result !== 'pending' && response.status < 500) delete aiRequests.current[operation]
    }
    if (!mounted.current) throw new Error('The flyer editor has closed.')
    if (!response.ok) throw new Error(data.error)
    return data
  }

  const run = async (operation: NonNullable<typeof busy>, work: () => Promise<void>) => {
    if (busy) return
    setBusy(operation)
    setError('')
    onStatus('')
    try { await work() }
    catch (failure) { if (mounted.current) setError(failure instanceof Error ? failure.message : 'The flyer request could not finish.') }
    finally { if (mounted.current) setBusy(null) }
  }

  const startSuggestion = () => run('suggest', async () => {
    const result = await send({ action: 'suggest', title: draft.title, supportingText: draft.summary,
      date: draft.date, time: draft.time, location: draft.location, output })
    setSuggestion(result.suggestion)
  })

  const editPhoto = () => run('edit', async () => {
    const result = await send({ action: 'edit', photo: draft.image, prompt: description, permission, overlay: draft.imageLayout === 'overlay', output })
    setEdit(result)
    setShowEdit(true)
    setTitle(`${draft.imageFileName || 'Student photo'} — edited`.slice(0, 120))
    setUses([])
    setNote('')
    onPreview(result.image)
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

  return <div style={stack}>
    <DenseSectionPanel title="Flyer" contentStyle={stack} actions={<Button variant="secondary" disabled={!!busy} onClick={() => void startSuggestion()}>
      {busy === 'suggest' ? 'Suggesting…' : 'Suggest copy and layout'}
    </Button>}>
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
      <Select label="Layout" value={eventTreatment(draft).id} onChange={event => onChange({ designId: event.target.value as EventTheme })}>
        {eventThemes.map(theme => <option key={theme.id} value={theme.id}>{theme.label}</option>)}
      </Select>
      <Disclosure summary="Visual treatment">
        <div style={{ ...stack, paddingBlock: spacing.sm }}>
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
      <Textarea label="Flyer headline" rows={2} maxLength={100} value={draft.flyerHeadline ?? draft.title.slice(0, 100)}
        onChange={event => onChange({ flyerHeadline: event.target.value })} />
      <Textarea label="Flyer supporting text" rows={3} maxLength={240} value={draft.flyerSupportingText ?? draft.summary.slice(0, 240)}
        onChange={event => onChange({ flyerSupportingText: event.target.value })} />
      {draft.kind === 'announcement' && <Input label="Flyer footer text" maxLength={140} value={draft.location}
        onChange={event => onChange({ location: event.target.value })} />}
      <label style={actions}>
        <input type="checkbox" checked={draft.includeLogo !== false} onChange={event => onChange({ includeLogo: event.target.checked })} />
        Include school logo
      </label>
      {suggestion && <DenseSectionPanel title="Suggested flyer" headingLevel="h4" contentStyle={stack} actions={
        <Button size="sm" onClick={() => {
          onChange({
            flyerHeadline: suggestion.headline, flyerSupportingText: suggestion.supportingText, designId: suggestion.designId,
            ...(suggestion.direction ? { flyerDirection: suggestion.direction } : {}),
            ...(suggestion.direction?.composition === 'photo-led' ? { imageLayout: 'separate' } : {}),
          })
          setSuggestion(null)
        }}>Apply suggestion</Button>
      }>
        <strong>{suggestion.headline}</strong>
        {suggestion.supportingText && <span>{suggestion.supportingText}</span>}
        <span>{eventThemes.find(theme => theme.id === suggestion.designId)?.label}</span>
        {suggestion.direction && <span>{[
          directionLabels.composition[suggestion.direction.composition],
          directionLabels.panel[suggestion.direction.panel],
          directionLabels.headline[suggestion.direction.headline],
          directionLabels.cta[suggestion.direction.cta],
        ].join(' · ')}</span>}
      </DenseSectionPanel>}
    </DenseSectionPanel>
    <DenseSectionPanel title="Flyer photo" contentStyle={stack} actions={
      <Button variant="secondary" disabled={!!busy || !!edit} onClick={onChoosePhoto}>
        {draft.image ? 'Change photo' : 'Choose approved photo'}
      </Button>
    }>
      {draft.image && <>
        <div style={actions}>
          {draft.imageFileName && <strong>{draft.imageFileName}</strong>}
          {managedPhoto && !editing && <Button size="sm" variant="secondary" onClick={() => { onStatus(''); setEditing(true) }}>Edit photo</Button>}
          <Button size="sm" variant="ghost" disabled={!!busy || !!edit} onClick={() => {
            closeEdit()
            onChange({ image: '', imageFileName: '', imageFileType: '', imageAlt: '' })
          }}>Remove photo</Button>
        </div>
        <Input label="Image description" value={draft.imageAlt} onChange={event => onChange({ imageAlt: event.target.value })} />
        <Select label="Photo placement" value={draft.imageLayout ?? 'separate'}
          onChange={event => onChange({ imageLayout: event.target.value === 'overlay' ? 'overlay' : 'separate' })}>
          <option value="separate">Separate from text</option>
          <option value="overlay">Behind text</option>
        </Select>
        <FieldGrid>
          <Input type="range" label="Horizontal photo position" min={0} max={100} value={draft.flyerPhotoX ?? 50}
            onChange={event => onChange({ flyerPhotoX: Number(event.target.value) })} />
          <Input type="range" label="Vertical photo position" min={0} max={100} value={draft.flyerPhotoY ?? 50}
            onChange={event => onChange({ flyerPhotoY: Number(event.target.value) })} />
        </FieldGrid>
      </>}
      {editing && <div style={stack}>
        {!edit && <>
          <Textarea label="How should the photo change?" rows={3} maxLength={600} value={description} disabled={!!busy}
            placeholder="Extend the ceiling and clear clutter behind the students." onChange={event => setDescription(event.target.value)} />
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: spacing.sm }}>
            <input type="checkbox" checked={permission} disabled={!!busy} onChange={event => setPermission(event.target.checked)} />
            I have permission to send the selected library photo to OpenAI for this edit.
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
    {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
  </div>
}

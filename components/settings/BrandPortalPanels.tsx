'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { emptyTextStyle } from '@/components/ui/EmptyState'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { Select } from '@/components/ui/Select'
import BrandWebsiteImport, { BrandSwatch } from './BrandWebsiteImport'
import { Textarea } from '@/components/ui/Textarea'
import {
  brandColorFields, brandColorPattern, brandFontStack, brandFonts, brandFormats, brandImageTypes, brandPortalUrl, maxBrandImageBytes,
  maxBrandPalettes, maxPaletteColors, minPaletteColors, requestBrandSource,
  type BrandDesign, type BrandPalette, type BrandPortal, type BrandReference,
} from '@/lib/brand-portal'
import { colors, radius, spacing, typography } from '@/lib/tokens'

const stack = { display: 'grid', gap: spacing.lg, minWidth: 0 }
const row = { display: 'flex', gap: spacing.sm, flexWrap: 'wrap' } as const
const font = (name: string) => brandFontStack(name, typography.fontSans)

function FontChoice({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const options = [...new Set([...brandFonts, ...(value ? [value] : [])])]
  return <Select label={label} value={value} style={{ fontFamily: font(value) }} onChange={event => onChange(event.target.value)}>
    <option value="">Default font</option>
    {options.map(name => <option key={name} value={name} style={{ fontFamily: font(name) }}>{name}</option>)}
  </Select>
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <div style={{ display: 'flex', alignItems: 'end', gap: spacing.sm }}>
    <Input label={label} placeholder="#17324D" maxLength={7} value={value} onChange={event => onChange(event.target.value)} />
    {brandColorPattern.test(value) && <BrandSwatch name={label} hex={value} />}
  </div>
}

export default function BrandPortalPanels({ tenant, initial, logo, writingExample }: { tenant: string; initial: BrandPortal; logo: string; writingExample: string }) {
  const [design, setDesign] = useState({ ...initial.design, extraColors: initial.design.extraColors ?? [], website: initial.design.website ?? '' })
  const [savedDesign, setSavedDesign] = useState(design)
  const [revision, setRevision] = useState(initial.revision)
  const [references, setReferences] = useState(initial.references)
  const [editing, setEditing] = useState<BrandReference | 'new' | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  // Every colour the school has set, in the order the pickers below define.
  const palette = [
    ...brandColorFields.map(({ key, label }) => ({ name: label, hex: design[key] })),
    ...design.extraColors,
  ].filter(color => brandColorPattern.test(color.hex))
  const formId = useId()

  const change = (patch: Partial<BrandDesign>) => {
    setDesign(current => ({ ...current, ...patch }))
    setError('')
    setStatus('')
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setStatus('')
    try {
      const response = await fetch(brandPortalUrl(tenant), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ design, revision }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      setRevision(result.revision)
      setDesign(result.design)
      setSavedDesign(result.design)
      setStatus('Brand guidelines saved.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The guidelines could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  const saveReference = (reference: BrandReference) => {
    setReferences(previous => [reference, ...previous.filter(item => item.id !== reference.id)]
      .sort((a, b) => Number(a.retired) - Number(b.retired)))
    setEditing(null)
  }

  return <div style={{ ...stack, marginBottom: spacing.xl }}>
    <DenseSectionPanel title="Visual identity" headingLevel="h2" actions={
      <Button type="submit" form={formId} disabled={saving || JSON.stringify(design) === JSON.stringify(savedDesign)}>
        {saving ? 'Saving…' : 'Save guidelines'}
      </Button>
    }>
      <form id={formId} onSubmit={save} style={stack}>
        <fieldset disabled={saving} style={{ minWidth: 0, border: 0, padding: 0, margin: 0 }}>
          <div style={stack}>
            <BrandWebsiteImport tenant={tenant} website={design.website} onApply={source => {
              const next: Partial<BrandDesign> = { website: source.url }
              if (source.colors.length) {
                brandColorFields.forEach(({ key }, index) => { if (source.colors[index]) next[key] = source.colors[index] })
                next.extraColors = source.colors.slice(brandColorFields.length).map((hex, index) => ({ name: `Color ${index + 4}`, hex }))
              }
              if (source.heading) next.headingFont = source.heading
              if (source.body) next.bodyFont = source.body
              change(next)
            }} />
            {design.website && <a href={design.website} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>
              Visual identity source · {design.website}
            </a>}
            {palette.length > 0 && <div aria-label="Brand colors" style={{ ...row, flexWrap: 'wrap', gap: spacing.md }}>
              {palette.map(({ name, hex }, index) => <span key={`${name}:${index}`} style={{ display: 'inline-flex', alignItems: 'center', gap: spacing.sm, minWidth: 0 }}>
                <BrandSwatch name={name || `Color ${index + 1}`} hex={hex} />
                <span style={{ ...typography.label, color: colors.textSecondary }}>{name || hex}</span>
              </span>)}
            </div>}
            <FieldGrid>
              {brandColorFields.map(({ key, label }) => <ColorField key={key} label={label}
                value={design[key]} onChange={value => change({ [key]: value })} />)}
            </FieldGrid>
            {design.extraColors.map((color, index) => {
              const number = index + 4
              const edit = (patch: Partial<typeof color>) => change({
                extraColors: design.extraColors.map((item, position) => position === index ? { ...item, ...patch } : item),
              })
              return <div key={index} style={{ ...stack, gap: spacing.sm }}>
                <FieldGrid>
                  <Input label={`Color ${number} name`} value={color.name} maxLength={40} onChange={event => edit({ name: event.target.value })} />
                  <ColorField label={`Color ${number} hex`} value={color.hex} onChange={hex => edit({ hex })} />
                </FieldGrid>
                <div><Button type="button" variant="ghost" size="sm" onClick={() => change({ extraColors: design.extraColors.filter((_, position) => position !== index) })}>
                  Remove {color.name || `color ${number}`}
                </Button></div>
              </div>
            })}
            <div><Button type="button" variant="secondary" onClick={() => change({
              extraColors: [...design.extraColors, { name: '', hex: '' }],
            })}>Add color</Button></div>
            <div style={stack}>
              <span style={typography.label}>Color palettes</span>
              {design.palettes.map((palette, index) => {
                const edit = (patch: Partial<BrandPalette>) => change({
                  palettes: design.palettes.map((item, position) => position === index ? { ...item, ...patch } : item),
                })
                return <div key={index} style={{ ...stack, gap: spacing.md, padding: spacing.lg,
                  border: `1px solid ${colors.border}`, borderRadius: radius.md }}>
                  <FieldGrid>
                    <Input label={`Palette ${index + 1} name`} value={palette.name} maxLength={40} onChange={event => edit({ name: event.target.value })} />
                    <Input label="Program or category" value={palette.program} maxLength={40} onChange={event => edit({ program: event.target.value })} />
                  </FieldGrid>
                  <FieldGrid>
                    {palette.colors.map((hex, position) => <ColorField key={position} label={`Color ${position + 1}`} value={hex}
                      onChange={value => edit({ colors: palette.colors.map((item, at) => at === position ? value : item) })} />)}
                  </FieldGrid>
                  <div style={row}>
                    {palette.colors.length < maxPaletteColors && <Button type="button" variant="secondary" size="sm"
                      onClick={() => edit({ colors: [...palette.colors, ''] })}>Add color</Button>}
                    {palette.colors.length > minPaletteColors && <Button type="button" variant="ghost" size="sm"
                      onClick={() => edit({ colors: palette.colors.slice(0, -1) })}>Remove last color</Button>}
                    <Button type="button" variant="ghost" size="sm" onClick={() => change({
                      palettes: design.palettes.filter((_, position) => position !== index),
                    })}>Remove {palette.name || `palette ${index + 1}`}</Button>
                  </div>
                </div>
              })}
              {design.palettes.length < maxBrandPalettes && <div><Button type="button" variant="secondary" onClick={() => change({
                palettes: [...design.palettes, { name: '', program: '', colors: ['', '', ''] }],
              })}>Add palette</Button></div>}
            </div>
            <FieldGrid>
              <FontChoice label="Heading font" value={design.headingFont} onChange={headingFont => change({ headingFont })} />
              <FontChoice label="Body font" value={design.bodyFont} onChange={bodyFont => change({ bodyFont })} />
            </FieldGrid>
            <Textarea label="Visual guidelines" hint="Optional layout rules Studio should follow, such as headline placement, spacing, and photo treatment."
              rows={4} maxLength={10000} value={design.layoutRules} onChange={event => change({ layoutRules: event.target.value })} />
          </div>
        </fieldset>
        <div aria-label="Brand preview" style={{ ...stack, background: colors.surfaceMuted, padding: spacing.lg, borderRadius: radius.md, overflowWrap: 'anywhere' }}>
          {/* The school configures its own logo URL. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo && <img src={logo} alt="School logo" style={{ maxWidth: '100%', maxHeight: '4rem', objectFit: 'contain', justifySelf: 'start' }} />}
          <div style={row}>{[
            ...brandColorFields.map(({ key, label }) => ({ name: label, hex: design[key] })), ...design.extraColors,
          ].map(({ name, hex }, index) => brandColorPattern.test(hex) && <BrandSwatch key={index} name={name || `Color ${index + 1}`} hex={hex} />)}</div>
          <div style={{ ...typography.h2, fontFamily: font(design.headingFont) }}>Heading preview</div>
          <div style={{ ...typography.body, fontFamily: font(design.bodyFont) }}>{writingExample.trim().split('\n')[0]?.slice(0, 140) || 'Body text preview'}</div>
        </div>
        {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
        {status && <p role="status" style={{ color: colors.success, margin: 0 }}>{status}</p>}
      </form>
    </DenseSectionPanel>
    <div id="reference-designs"><DenseSectionPanel title="Reference designs" headingLevel="h2" actions={<Button type="button" variant="secondary" onClick={() => setEditing('new')}>Add design</Button>}>
      {!references.length && <p style={emptyTextStyle}>No reference designs yet.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 15rem), 1fr))', gap: spacing.lg }}>
        {references.map(reference => <DenseSectionPanel key={reference.id} title={reference.title}
          actions={<Button variant="ghost" size="sm" aria-label={`Edit ${reference.title}`} onClick={() => setEditing(reference)}>Edit</Button>}
          contentStyle={stack}>
          <ReferenceImage tenant={tenant} reference={reference} />
          <div style={row}>
            <Badge size="sm" variant={reference.retired ? 'inactive' : 'success'}>{reference.retired ? 'Retired' : 'Active'}</Badge>
            {brandFormats.filter(format => reference.formats.includes(format.value)).map(format => <Badge key={format.value} size="sm">{format.label}</Badge>)}
          </div>
          {reference.observations && <div><strong>What Studio sees</strong>
            <p style={{ margin: 0, color: colors.textSecondary, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{reference.observations}</p>
          </div>}
          {reference.notes && <div><strong>Prompt Studio uses</strong>
            <p style={{ margin: 0, color: colors.textSecondary, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{reference.notes}</p>
          </div>}
        </DenseSectionPanel>)}
      </div>
    </DenseSectionPanel></div>
    {editing && <ReferenceEditor tenant={tenant} reference={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSave={saveReference} />}
  </div>
}

function ReferenceImage({ tenant, reference }: { tenant: string; reference: BrandReference }) {
  const src = brandPortalUrl(tenant, { id: reference.id, revision: reference.revision })
  return <a href={src} target="_blank" rel="noreferrer" aria-label={`Open ${reference.title} image`}
    style={{ display: 'block', background: colors.surfaceMuted, borderRadius: radius.md }}>
    {/* Use the browser session for the private image URL. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={src} alt={reference.title} loading="lazy" style={{ display: 'block', width: '100%', height: '12rem', objectFit: 'contain' }} />
  </a>
}

function ReferenceEditor({ tenant, reference, onClose, onSave }: {
  tenant: string
  reference?: BrandReference
  onClose: () => void
  onSave: (reference: BrandReference) => void
}) {
  const [title, setTitle] = useState(reference?.title || '')
  const [formats, setFormats] = useState(reference?.formats || [])
  const [notes, setNotes] = useState(reference?.notes || '')
  const [observations, setObservations] = useState(reference?.observations || '')
  const [analyzing, setAnalyzing] = useState(false)
  const [status, setStatus] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const formId = useId()

  useEffect(() => {
    if (!file) { setPreview(''); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const save = async (mode: 'edit' | 'toggle') => {
    if (saving || analyzing) return
    const existing = mode === 'toggle' ? reference : undefined
    const form = new FormData()
    form.set('title', existing?.title ?? title)
    form.set('notes', existing?.notes ?? notes)
    form.set('observations', existing?.observations ?? observations)
    for (const format of existing?.formats ?? formats) form.append('formats', format)
    form.set('retired', String(existing ? !existing.retired : reference?.retired ?? false))
    if (file && !existing) {
      if (!brandImageTypes.includes(file.type) || file.size > maxBrandImageBytes) {
        setError('Choose a JPG, PNG, or WebP image up to 4 MB.')
        return
      }
      form.set('image', file)
    }
    setSaving(true)
    setError('')
    try {
      const response = await fetch(brandPortalUrl(tenant, reference), { method: 'POST', body: form })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      onSave(data)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The design could not be saved.')
      setSaving(false)
    }
  }

  async function analyze() {
    const form = new FormData()
    form.set('kind', 'design')
    form.set('permission', 'true')
    if (file) form.set('image', file)
    else if (reference) {
      form.set('id', reference.id)
      form.set('revision', reference.revision)
    } else return
    setAnalyzing(true)
    setError('')
    setStatus('')
    try {
      const draft = await requestBrandSource<{ observations: string; prompt: string }>(tenant, 'analyze', form)
      setObservations(draft.observations)
      setNotes(draft.prompt)
      setStatus('Analysis ready. Edit the prompt before saving it for Studio.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Studio could not analyze this design.')
    } finally {
      setAnalyzing(false)
    }
  }

  const changed = !!reference && (title !== reference.title || notes !== reference.notes ||
    observations !== (reference.observations || '') || JSON.stringify(formats) !== JSON.stringify(reference.formats) || !!file)
  const busy = saving || analyzing
  return <Modal isOpen onClose={busy ? undefined : onClose} layout="fixed">
    <ModalHeader title={reference ? 'Edit reference design' : 'Add reference design'} onClose={busy ? undefined : onClose} />
    <ModalBody>
      <form id={formId} onSubmit={event => { event.preventDefault(); void save('edit') }} style={stack}>
        <fieldset disabled={busy} style={{ ...stack, margin: 0, padding: 0, border: 0 }}>
          <Input label="Design name" value={title} maxLength={120} onChange={event => setTitle(event.target.value)} />
          <MultiSelect label="Use for" ariaLabel="Use for" options={brandFormats} value={formats} onChange={setFormats} disabled={busy} />
          <Input label={reference ? 'Replace image' : 'Design image'} type="file" accept={brandImageTypes.join(',')}
            hint="Saved designs are stored privately for your school. JPG, PNG or WebP up to 4 MB."
            onChange={event => {
              const next = event.target.files?.[0]
              if (!next) return
              setFile(next)
              if (observations) setNotes('')
              setObservations('')
              setStatus('')
              setError('')
            }} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview ? <img src={preview} alt="Selected design preview" style={{ maxWidth: '100%', maxHeight: '12rem', objectFit: 'contain', justifySelf: 'start' }} />
            : reference && <ReferenceImage tenant={tenant} reference={reference} />}
          {(file || reference) && <div style={{ ...stack, gap: spacing.sm }}>
            <div><Button type="button" variant="secondary" onClick={() => void analyze()} disabled={busy}>
              {analyzing ? 'Reading design…' : 'Analyze with OpenAI'}
            </Button></div>
            <span style={{ ...typography.helper, color: colors.textSecondary }}>This sends the selected design image to OpenAI for analysis.</span>
          </div>}
          {observations && <div><strong>What Studio sees</strong>
            <p style={{ margin: 0, color: colors.textSecondary, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{observations}</p>
          </div>}
          <Textarea label="Prompt Studio will use" hint="Edit these directions and save to use them in future drafts. An observation becomes a rule only when you include it here."
            value={notes} maxLength={4000} rows={4} onChange={event => setNotes(event.target.value)} />
        </fieldset>
        {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
        {status && <p role="status" style={{ color: colors.success, margin: 0 }}>{status}</p>}
      </form>
    </ModalBody>
    <ModalFooter leading={reference && <Button variant="ghost" disabled={busy || changed} onClick={() => void save('toggle')}>
      {reference.retired ? 'Restore design' : 'Retire design'}
    </Button>}>
      <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
      <Button type="submit" form={formId} disabled={busy || (!!reference && !changed)}>{saving ? 'Saving…' : 'Save design'}</Button>
    </ModalFooter>
  </Modal>
}

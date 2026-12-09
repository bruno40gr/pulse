'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { Textarea } from '@/components/ui/Textarea'
import {
  brandColorFields, brandColorPattern, brandFormats, brandImageTypes, brandPortalUrl, maxBrandImageBytes,
  type BrandDesign, type BrandPortal, type BrandReference,
} from '@/lib/brand-portal'
import { colors, radius, spacing, typography } from '@/lib/tokens'

const stack = { display: 'grid', gap: spacing.lg, minWidth: 0 }
const row = { display: 'flex', gap: spacing.sm, flexWrap: 'wrap' } as const
const font = (name: string) => name ? `${JSON.stringify(name)}, ${typography.fontSans}` : typography.fontSans

export default function BrandPortalPanels({ tenant, initial, logo }: { tenant: string; initial: BrandPortal; logo: string }) {
  const [design, setDesign] = useState(initial.design)
  const [savedDesign, setSavedDesign] = useState(initial.design)
  const [revision, setRevision] = useState(initial.revision)
  const [references, setReferences] = useState(initial.references)
  const [editing, setEditing] = useState<BrandReference | 'new' | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const formId = useId()

  const change = (key: keyof BrandDesign, value: string) => {
    setDesign(current => ({ ...current, [key]: value }))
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
        <fieldset disabled={saving} style={{ ...stack, border: 0, padding: 0, margin: 0 }}>
          <FieldGrid>
            {brandColorFields.map(({ key, label }) => <Input key={key} label={label} placeholder="#17324D" maxLength={7}
              value={design[key]} onChange={event => change(key, event.target.value)} />)}
          </FieldGrid>
          <FieldGrid>
            <Input label="Heading font" maxLength={100} value={design.headingFont} onChange={event => change('headingFont', event.target.value)} />
            <Input label="Body font" maxLength={100} value={design.bodyFont} onChange={event => change('bodyFont', event.target.value)} />
          </FieldGrid>
          <Textarea label="Visual guidelines" rows={4} maxLength={10000} value={design.layoutRules} onChange={event => change('layoutRules', event.target.value)} />
          <Textarea label="Writing examples" rows={4} maxLength={10000} value={design.voiceExamples} onChange={event => change('voiceExamples', event.target.value)} />
        </fieldset>
        <div aria-label="Brand preview" style={{ ...stack, background: colors.surfaceMuted, padding: spacing.lg, borderRadius: radius.md, overflowWrap: 'anywhere' }}>
          {/* The school configures its own logo URL. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo && <img src={logo} alt="School logo" style={{ maxWidth: '100%', maxHeight: '4rem', objectFit: 'contain', justifySelf: 'start' }} />}
          <div style={row}>{brandColorFields.map(({ key, label }) => {
            const color = design[key]
            return brandColorPattern.test(color) ? <span key={key} aria-label={`${label} ${color}`} title={`${label} ${color}`}
              style={{ display: 'inline-block', width: spacing['3xl'], height: spacing['3xl'], borderRadius: radius.sm, border: `1px solid ${colors.border}`, background: color }} /> : null
          })}</div>
          <div style={{ ...typography.h2, fontFamily: font(design.headingFont) }}>Heading preview</div>
          <div style={{ ...typography.body, fontFamily: font(design.bodyFont) }}>{design.voiceExamples.trim().split('\n')[0]?.slice(0, 140) || 'Body text preview'}</div>
        </div>
        {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
        {status && <p role="status" style={{ color: colors.success, margin: 0 }}>{status}</p>}
      </form>
    </DenseSectionPanel>
    <DenseSectionPanel title="Reference designs" headingLevel="h2" actions={<Button variant="secondary" onClick={() => setEditing('new')}>Add design</Button>}>
      {!references.length && <p style={{ color: colors.textSecondary, margin: 0 }}>No reference designs yet.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 15rem), 1fr))', gap: spacing.lg }}>
        {references.map(reference => <DenseSectionPanel key={reference.id} title={reference.title}
          actions={<Button variant="ghost" size="sm" aria-label={`Edit ${reference.title}`} onClick={() => setEditing(reference)}>Edit</Button>}
          contentStyle={stack}>
          <ReferenceImage tenant={tenant} reference={reference} />
          <div style={row}>
            <Badge size="sm" variant={reference.retired ? 'inactive' : 'success'}>{reference.retired ? 'Retired' : 'Active'}</Badge>
            {brandFormats.filter(format => reference.formats.includes(format.value)).map(format => <Badge key={format.value} size="sm">{format.label}</Badge>)}
          </div>
          {reference.notes && <p style={{ margin: 0, color: colors.textSecondary, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{reference.notes}</p>}
        </DenseSectionPanel>)}
      </div>
    </DenseSectionPanel>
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
    if (saving) return
    const existing = mode === 'toggle' ? reference : undefined
    const form = new FormData()
    form.set('title', existing?.title ?? title)
    form.set('notes', existing?.notes ?? notes)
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

  const changed = !!reference && (title !== reference.title || notes !== reference.notes ||
    JSON.stringify(formats) !== JSON.stringify(reference.formats) || !!file)
  return <Modal isOpen onClose={saving ? undefined : onClose} layout="fixed">
    <ModalHeader title={reference ? 'Edit reference design' : 'Add reference design'} onClose={saving ? undefined : onClose} />
    <ModalBody>
      <form id={formId} onSubmit={event => { event.preventDefault(); void save('edit') }} style={stack}>
        <fieldset disabled={saving} style={{ ...stack, margin: 0, padding: 0, border: 0 }}>
          <Input label="Design name" value={title} maxLength={120} onChange={event => setTitle(event.target.value)} />
          <MultiSelect label="Use for" ariaLabel="Use for" options={brandFormats} value={formats} onChange={setFormats} disabled={saving} />
          <Textarea label="Design notes" value={notes} maxLength={4000} rows={3} onChange={event => setNotes(event.target.value)} />
          <Input label={reference ? 'Replace image' : 'Design image'} type="file" accept={brandImageTypes.join(',')} onChange={event => setFile(event.target.files?.[0] ?? null)} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview ? <img src={preview} alt="Selected design preview" style={{ maxWidth: '100%', maxHeight: '12rem', objectFit: 'contain', justifySelf: 'start' }} />
            : reference && <ReferenceImage tenant={tenant} reference={reference} />}
        </fieldset>
        {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
      </form>
    </ModalBody>
    <ModalFooter leading={reference && <Button variant="ghost" disabled={saving || changed} onClick={() => void save('toggle')}>
      {reference.retired ? 'Restore design' : 'Retire design'}
    </Button>}>
      <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
      <Button type="submit" form={formId} disabled={saving || (!!reference && !changed)}>{saving ? 'Saving…' : 'Save design'}</Button>
    </ModalFooter>
  </Modal>
}

'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { SlidePanel } from '@/components/ui/SlidePanel'
import { SlidePanelActionBar } from '@/components/ui/SlidePanelActionBar'
import { SlidePanelContent } from '@/components/ui/SlidePanelContent'
import { SlidePanelHeader } from '@/components/ui/SlidePanelHeader'
import { Textarea } from '@/components/ui/Textarea'
import { Badge } from '@/components/ui/Badge'
import { emptyTextStyle } from '@/components/ui/EmptyState'
import { brandFormats, brandImageTypes, brandPortalUrl, maxBrandImageBytes, requestBrandSource, type BrandReference } from '@/lib/brand-portal'
import { useIsMobile } from '@/lib/useMediaQuery'
import { colors, radius, spacing, typography } from '@/lib/tokens'

const stack = { display: 'grid', gap: spacing.md, minWidth: 0 } as const

/** The reference library Studio reads. Add, edit, retire and analyse; images stay private. */
export function BrandReferencesEditor({ tenant, initial, onClose, onChange }: {
  tenant: string; initial: BrandReference[]; onClose: () => void; onChange?: (references: BrandReference[]) => void
}) {
  const [references, setReferences] = useState(initial)
  const [editing, setEditing] = useState<BrandReference | 'new' | null>(null)
  const mobile = useIsMobile(820)
  return <SlidePanel isOpen onClose={onClose} ariaLabel="Reference designs">
    <SlidePanelHeader title="Reference designs" onClose={onClose} />
    <SlidePanelContent density="compact">
      <div style={{ ...stack, gap: spacing.lg, paddingBottom: spacing.xl }}>
        <div><Button variant="secondary" type="button" onClick={() => setEditing('new')}>Add design</Button></div>
        {!references.length && <p style={emptyTextStyle}>No reference designs yet.</p>}
        {references.map(reference => {
          const src = brandPortalUrl(tenant, { id: reference.id, revision: reference.revision })
          return <div key={reference.id} style={{ ...stack, paddingBottom: spacing.md, borderBottom: `1px solid ${colors.borderLight}` }}>
            <div style={{ display: 'flex', gap: spacing.md, alignItems: 'flex-start' }}>
              <a href={src} target="_blank" rel="noreferrer" aria-label={`Open ${reference.title}`}
                style={{ display: 'block', flex: '0 0 88px', height: 88, background: colors.surfaceMuted, borderRadius: radius.md, overflow: 'hidden' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={reference.title} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              </a>
              <div style={{ ...stack, gap: spacing.xs, flex: '1 1 auto' }}>
                <span style={{ ...typography.body, color: colors.text, fontWeight: typography.weightSemibold }}>{reference.title}</span>
                <div style={{ display: 'flex', gap: spacing.xs, flexWrap: 'wrap' }}>
                  <Badge size="sm" variant={reference.retired ? 'inactive' : 'success'}>{reference.retired ? 'Retired' : 'Active'}</Badge>
                  {brandFormats.filter(format => reference.formats.includes(format.value)).map(format => <Badge key={format.value} size="sm">{format.label}</Badge>)}
                </div>
              </div>
              <Button variant="ghost" size="sm" aria-label={`Edit ${reference.title}`} onClick={() => setEditing(reference)}>Edit</Button>
            </div>
          </div>
        })}
      </div>
    </SlidePanelContent>
    <SlidePanelActionBar isMobile={mobile}><Button onClick={onClose}>Done</Button></SlidePanelActionBar>
    {editing && <ReferenceEditor tenant={tenant} reference={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)}
      onSave={reference => {
        setReferences(previous => {
          const next = [reference, ...previous.filter(item => item.id !== reference.id)].sort((a, b) => Number(a.retired) - Number(b.retired))
          onChange?.(next)
          return next
        })
        setEditing(null)
      }} />}
  </SlidePanel>
}

function ReferenceThumb({ src, alt }: { src: string; alt: string }) {
  return <div style={{ display: 'contents' }}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={src} alt={alt} style={{ maxWidth: '100%', maxHeight: '12rem', objectFit: 'contain', justifySelf: 'start' }} />
  </div>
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
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The design could not be saved.')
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
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Studio could not analyze this design.')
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
      <div style={stack}>
        <Input label="Design name" value={title} maxLength={120} onChange={event => setTitle(event.target.value)} />
        <MultiSelect label="Use for" ariaLabel="Use for" options={brandFormats} value={formats} onChange={setFormats} disabled={busy} />
        <Input label={reference ? 'Replace image' : 'Design image'} type="file" accept={brandImageTypes.join(',')}
          hint="Stored privately for your school. JPG, PNG or WebP up to 4 MB."
          onChange={event => {
            const next = event.target.files?.[0]
            if (!next) return
            setFile(next)
            if (observations) setNotes('')
            setObservations('')
            setStatus('')
            setError('')
          }} />
        {preview
          ? <ReferenceThumb src={preview} alt="Selected design preview" />
          : reference && <ReferenceThumb src={brandPortalUrl(tenant, { id: reference.id, revision: reference.revision })} alt={reference.title} />}
        {(file || reference) && <div style={stack}>
          <div><Button type="button" variant="secondary" onClick={() => void analyze()} disabled={busy}>
            {analyzing ? 'Reading design…' : 'Analyze with OpenAI'}
          </Button></div>
          <span style={{ ...typography.helper, color: colors.textMuted }}>This sends the selected design image to OpenAI for analysis.</span>
        </div>}
        {observations && <div><strong>What Studio sees</strong>
          <p style={{ margin: 0, color: colors.textSecondary, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{observations}</p>
        </div>}
        <Textarea label="Prompt Studio will use" hint="Edit these directions and save to use them in future drafts. An observation becomes a rule only when you include it here."
          value={notes} maxLength={4000} rows={4} onChange={event => setNotes(event.target.value)} />
        {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
        {status && <p role="status" style={{ margin: 0, color: colors.success }}>{status}</p>}
      </div>
    </ModalBody>
    <ModalFooter leading={reference && <Button variant="ghost" disabled={busy || changed} onClick={() => void save('toggle')}>
      {reference.retired ? 'Restore design' : 'Retire design'}
    </Button>}>
      <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
      <Button disabled={busy || (!!reference && !changed)} onClick={() => void save('edit')}>{saving ? 'Saving…' : 'Save design'}</Button>
    </ModalFooter>
  </Modal>
}


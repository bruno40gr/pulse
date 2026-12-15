'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { emptyTextStyle } from '@/components/ui/EmptyState'
import { Input } from '@/components/ui/Input'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Textarea'
import { matchesPhoto, maxPhotoBytes, photoLibraryUrl, photoTypes, photoUses, type PhotoUsage, type StudentPhoto } from '@/lib/student-photos'
import { websiteViews } from '@/lib/work-area-navigation'
import { colors, spacing, typography } from '@/lib/tokens'

const stack = { display: 'grid', gap: spacing.lg, minWidth: 0 }
const photoGrid = { ...stack, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 14rem), 1fr))' }
const photoPreview = { width: '100%', aspectRatio: '4 / 3', objectFit: 'contain', background: colors.surfaceMuted } as const

export default function StudentPhotoLibrary({ tenant }: { tenant: string }) {
  const [photos, setPhotos] = useState<StudentPhoto[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [reload, setReload] = useState(0)
  const [search, setSearch] = useState('')
  const [edit, setEdit] = useState<StudentPhoto | 'new' | null>(null)
  const [usage, setUsage] = useState<StudentPhoto | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void fetch(photoLibraryUrl(tenant), { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Photo library unavailable.')
        const data = await response.json()
        if (!controller.signal.aborted) setPhotos(data.photos)
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true) })
    return () => controller.abort()
  }, [tenant, reload])

  return <DenseSectionPanel title="Student photos" headingLevel="h2" style={{ marginBottom: spacing.xl }} contentStyle={stack}
    actions={photos !== null && <Button variant="secondary" onClick={() => setEdit('new')}>Add photo</Button>}>
    {loadError ? <div><p role="alert">The photo library could not be loaded.</p><Button variant="secondary" onClick={() => { setLoadError(false); setReload(value => value + 1) }}>Retry</Button></div>
      : photos === null ? <LoadingSkeleton label="Loading student photos" variant="cards" rows={1} />
        : <>
          {photos.length > 0 && <Input type="search" label="Find photos" value={search} onChange={event => setSearch(event.target.value)} />}
          {!photos.length && <p style={emptyTextStyle}>No student photos yet.</p>}
          {photos.length > 0 && !photos.some(photo => matchesPhoto(photo, search)) && <p style={emptyTextStyle}>No photos match your search.</p>}
          <div style={photoGrid}>
            {photos.filter(photo => matchesPhoto(photo, search)).map(photo => {
              const available = photo.effective_uses ?? photo.approved_uses
              return <DenseSectionPanel key={photo.id} title={photo.title}
              actions={<Button size="sm" variant="ghost" aria-label={`Edit ${photo.title}`} onClick={() => setEdit(photo)}>Edit</Button>} contentStyle={stack}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Private thumbnail needs the current browser session. */}
              <img src={photoLibraryUrl(tenant, { id: photo.id, view: 'image' })} loading="lazy" alt={photo.title} style={photoPreview} />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.xs }}>
                {available.length ? photoUses.filter(use => available.includes(use.value)).map(use =>
                  <Badge key={use.value} variant="success" size="sm">{use.label} approved</Badge>) : <Badge variant="inactive" size="sm">No approved uses</Badge>}
                {available.length < photo.approved_uses.length && <Badge variant="warning" size="sm">Source approval withdrawn</Badge>}
              </div>
              {photo.tags.length > 0 && <p style={{ margin: 0, color: colors.textSecondary, overflowWrap: 'anywhere' }}>{photo.tags.join(' · ')}</p>}
              <div><Button size="sm" variant="ghost" aria-label={`See where ${photo.title} is used`} onClick={() => setUsage(photo)}>View usage</Button></div>
            </DenseSectionPanel>
            })}
          </div>
        </>}
    {edit && <PhotoEditor key={edit === 'new' ? 'new' : edit.id} tenant={tenant} photo={edit === 'new' ? undefined : edit}
      onClose={() => setEdit(null)} onSave={() => {
        setPhotos(null)
        setReload(value => value + 1)
        setEdit(null)
      }} />}
    {usage && <PhotoUsageDialog tenant={tenant} photo={usage} onClose={() => setUsage(null)} />}
  </DenseSectionPanel>
}

function PhotoEditor({ tenant, photo, onClose, onSave }: {
  tenant: string
  photo?: StudentPhoto
  onClose: () => void
  onSave: (photo: StudentPhoto) => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState(photo?.title ?? '')
  const [tags, setTags] = useState(photo?.tags.join(', ') ?? '')
  const [note, setNote] = useState(photo?.approval_note ?? '')
  const [uses, setUses] = useState(photo?.approved_uses ?? [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState('')
  const formId = useId()

  useEffect(() => {
    if (!file) { setPreview(''); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    if (!title.trim()) { setError('Give the photo a name.'); return }
    if (!photo && (!file || file.size > maxPhotoBytes || !photoTypes.includes(file.type))) {
      setError('Choose a JPG, PNG, or WebP photo up to 4 MB.')
      return
    }
    const body = new FormData()
    body.set('title', title)
    body.set('tags', tags)
    body.set('approval_note', note)
    for (const use of uses) body.append('approved_uses', use)
    if (photo) body.set('revision', photo.revision)
    if (file) body.set('image', file)
    setSaving(true)
    setError('')
    try {
      const response = await fetch(photoLibraryUrl(tenant, { id: photo?.id }), { method: 'POST', body })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      onSave(result)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The photo could not be saved.')
      setSaving(false)
    }
  }

  const image = preview || (photo ? photoLibraryUrl(tenant, { id: photo.id, view: 'image' }) : '')
  return <Modal isOpen onClose={saving ? undefined : onClose} size="lg" layout="fixed">
    <ModalHeader title={photo ? 'Edit student photo' : 'Add student photo'} onClose={saving ? undefined : onClose} />
    <ModalBody>
      <form id={formId} onSubmit={save} style={stack}>
        {!photo && <Input label="Photo" type="file" accept={photoTypes.join(',')} disabled={saving} onChange={event => setFile(event.target.files?.[0] ?? null)} />}
        {image && /* eslint-disable-next-line @next/next/no-img-element */
          <img src={image} alt="Student photo preview" style={{ ...photoPreview, maxHeight: '12rem' }} />}
        <Input label="Photo name" maxLength={120} disabled={saving} value={title} onChange={event => setTitle(event.target.value)} />
        <Input label="Tags" hint="Separate tags with commas." maxLength={492} disabled={saving} value={tags} onChange={event => setTags(event.target.value)} />
        <fieldset disabled={saving} style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.lg, margin: 0, padding: 0, border: 0 }}>
          <legend style={{ ...typography.label, marginBottom: spacing.xs }}>Approved uses</legend>
          {photoUses.map(use => <label key={use.value} style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>
            <input type="checkbox" checked={uses.includes(use.value)}
              onChange={event => setUses(event.target.checked ? [...uses, use.value] : uses.filter(value => value !== use.value))} />
            {use.label}
          </label>)}
        </fieldset>
        <Textarea label="Approval note (optional)" maxLength={2000} rows={3} disabled={saving} value={note} onChange={event => setNote(event.target.value)} />
        {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
      </form>
    </ModalBody>
    <ModalFooter>
      <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
      <Button type="submit" form={formId} disabled={saving}>{saving ? 'Saving…' : 'Save photo'}</Button>
    </ModalFooter>
  </Modal>
}

function PhotoUsageDialog({ tenant, photo, onClose }: { tenant: string; photo: StudentPhoto; onClose: () => void }) {
  const [items, setItems] = useState<PhotoUsage[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void fetch(photoLibraryUrl(tenant, { id: photo.id, view: 'usage' }), { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Photo usage unavailable.')
        const data = await response.json()
        if (!controller.signal.aborted) setItems(data.items)
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [tenant, photo.id])
  return <Modal isOpen onClose={onClose} layout="fixed">
    <ModalHeader title={`Where ${photo.title} is used`} onClose={onClose} />
    <ModalBody>
      {failed ? <p role="alert">Photo usage could not be loaded.</p>
        : items === null ? <LoadingSkeleton label="Loading photo usage" />
          : items.length ? <ul style={stack}>{items.map(item => {
            const view = websiteViews.find(view => view.kind === item.kind)
            return <li key={item.id}>
              {view ? <Link href={`/dashboard/website-content/${view.slug}`} style={{ color: colors.link }}>{item.title}</Link> : item.title}
              {' · '}{[item.in_draft && 'Draft', item.published && 'Published'].filter(Boolean).join(' and ')}
            </li>
          })}</ul> : <p>This photo has no saved uses in Web Content.</p>}
    </ModalBody>
  </Modal>
}

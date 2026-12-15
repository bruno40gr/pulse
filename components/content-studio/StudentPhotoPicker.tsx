'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { emptyTextStyle } from '@/components/ui/EmptyState'
import { Input } from '@/components/ui/Input'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { matchesPhoto, photoLibraryUrl, photoRatios, photoUses, type PhotoCrop, type PhotoUse, type StudentPhoto } from '@/lib/student-photos'
import { colors, radius, spacing } from '@/lib/tokens'

const stack = { display: 'grid', gap: spacing.md, minWidth: 0 }

export default function StudentPhotoPicker({ tenant, portrait, requestedUse, keepFullFrame = false, onClose, onChoose }: {
  tenant: string
  portrait: boolean
  requestedUse?: PhotoUse
  keepFullFrame?: boolean
  onClose: () => void
  onChoose: (result: { url: string; title: string }) => void
}) {
  const [use, setUse] = useState<PhotoUse>(requestedUse ?? 'website')
  const [photos, setPhotos] = useState<StudentPhoto[] | null>(null)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<StudentPhoto | null>(null)
  const [crop, setCrop] = useState<PhotoCrop>({ ratio: portrait ? 'portrait' : 'landscape', x: 50, y: 50 })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const preset = photoRatios.find(option => option.value === crop.ratio) ?? photoRatios[0]
  const thumb = (id: string) => photoLibraryUrl(tenant, { id, approved: true, view: 'image', use })

  useEffect(() => {
    const controller = new AbortController()
    void fetch(photoLibraryUrl(tenant, { approved: true, use }), { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Student photos are unavailable.')
        const data = await response.json()
        if (!controller.signal.aborted) setPhotos(data.photos)
      })
      .catch(() => { if (!controller.signal.aborted) setError('Approved photos could not be loaded.') })
    return () => controller.abort()
  }, [tenant, use])

  const usePhoto = async () => {
    if (!selected || saving) return
    setSaving(true)
    setError('')
    try {
      const url = `${photoLibraryUrl(tenant, { id: selected.id, use })}&action=crop`
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(keepFullFrame ? { frame: 'original' } : crop) })
      const data = await response.json()
      if (!response.ok) {
        if (response.status === 409) {
          setPhotos(items => items?.filter(item => item.id !== selected.id) ?? null)
          setSelected(null)
        }
        throw new Error(data.error)
      }
      onChoose({ url: data.url, title: selected.title })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The crop could not be saved.')
      setSaving(false)
    }
  }

  return <Modal isOpen layout="fixed" size="lg" onClose={saving ? undefined : onClose}>
    <ModalHeader title={selected && !keepFullFrame ? 'Crop student photo' : 'Choose an approved photo'} onClose={saving ? undefined : onClose}
      onBack={selected && !saving ? () => { setSelected(null); setError('') } : undefined} />
    <ModalBody style={stack}>
      {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
      {portrait && !requestedUse && !selected && <Select label="Use photo for" value={use} onChange={event => {
        setPhotos(null)
        setError('')
        setUse(event.target.value as PhotoUse)
      }}>
        {photoUses.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </Select>}
      {selected ? <>
        {/* eslint-disable-next-line @next/next/no-img-element -- Private thumbnail needs the current browser session. */}
        <img src={thumb(selected.id)} alt={`${selected.title}, ${keepFullFrame ? "photo" : "crop"} preview`} style={{
          width: '100%', maxWidth: preset.value === 'portrait' ? '16rem' : '26rem', justifySelf: 'center',
          aspectRatio: keepFullFrame ? undefined : `${preset.width} / ${preset.height}`,
          objectFit: keepFullFrame ? 'contain' : 'cover', objectPosition: `${crop.x}% ${crop.y}%`,
          background: colors.surfaceMuted, borderRadius: radius.md,
        }} />
        {!keepFullFrame && <><Select label="Crop size" disabled={saving} value={crop.ratio} onChange={event => setCrop({ ...crop, ratio: event.target.value as PhotoCrop['ratio'] })}>
          {photoRatios.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </Select>
        <Input type="range" label="Horizontal position" min={0} max={100} disabled={saving} value={crop.x} onChange={event => setCrop({ ...crop, x: Number(event.target.value) })} />
        <Input type="range" label="Vertical position" min={0} max={100} disabled={saving} value={crop.y} onChange={event => setCrop({ ...crop, y: Number(event.target.value) })} /></>}
      </> : photos === null ? !error && <LoadingSkeleton label="Loading approved photos" rows={2} />
        : <>
          {photos.length > 0 && <Input type="search" label="Find approved photos" value={search} onChange={event => setSearch(event.target.value)} />}
          {!photos.length && <p style={emptyTextStyle}>No photos are approved for this use.</p>}
          {photos.length > 0 && !photos.some(photo => matchesPhoto(photo, search)) && <p style={{ margin: 0 }}>No photos match your search.</p>}
          <div style={{ ...stack, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 11rem), 1fr))' }}>
            {photos.filter(photo => matchesPhoto(photo, search)).map(photo =>
              <Button variant="secondary" key={photo.id} onClick={() => { setSelected(photo); setError('') }}
                style={{ display: 'grid', gap: spacing.xs, height: 'auto', minWidth: 0, whiteSpace: 'normal', textAlign: 'left', overflowWrap: 'anywhere', padding: spacing.sm }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- Private thumbnail needs the current browser session. */}
                <img src={thumb(photo.id)} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: radius.sm }} />
                <strong>{photo.title}</strong>
                <span>{photoUses.filter(use => photo.approved_uses.includes(use.value)).map(use => use.label).join(' · ')}</span>
              </Button>
            )}
          </div>
        </>}
    </ModalBody>
    <ModalFooter>
      <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
      {selected && <Button disabled={saving} onClick={usePhoto}>{saving ? 'Adding…' : keepFullFrame ? 'Use photo' : 'Use cropped photo'}</Button>}
    </ModalFooter>
  </Modal>
}

'use client'

import { useRef, useState } from 'react'
import Image from 'next/image'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { spacing } from '@/lib/tokens'
import { serviceImages, suggestedServiceImages } from './service-images'
import styles from './school-setup.module.css'

export default function ServiceImageSection({ name, value, onChange, eventImage = false, embedded = false }: { name: string; value: string; onChange: (value: string) => void; eventImage?: boolean; embedded?: boolean }) {
  const [uploading, setUploading] = useState(false)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [browse, setBrowse] = useState(false)
  const request = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const suggested = suggestedServiceImages(name)
  const images = browse || !suggested.length ? serviceImages : suggested
  const selected = serviceImages.find(image => image.src === value)
  const choose = (src: string) => { request.current++; setError(''); setUploading(false); setFileName(''); onChange(src) }
  const upload = (file?: File) => {
    if (!file) return
    const currentRequest = ++request.current
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size >= 5 * 1024 * 1024) { setError('Choose a PNG, JPEG or WebP image under 5 MB.'); return }
    setError(''); setUploading(true)
    const reader = new FileReader()
    reader.onload = () => {
      if (request.current !== currentRequest || typeof reader.result !== 'string') return
      const src = reader.result
      const image = new window.Image()
      image.onload = () => { if (request.current === currentRequest) { setUploading(false); setFileName(file.name); onChange(src) } }
      image.onerror = () => { if (request.current === currentRequest) { setUploading(false); setError('This image could not be opened. Choose another file.') } }
      image.src = src
    }
    reader.onerror = () => { if (request.current === currentRequest) { setUploading(false); setError('The image could not be read. Try another file.') } }
    reader.readAsDataURL(file)
  }
  return <DenseSectionPanel style={embedded ? { border: 0, padding: 0 } : undefined} title={embedded ? undefined : eventImage ? 'Upload image' : 'Service image'} headingLevel="h2" actions={!eventImage && value && <Button type="button" size="sm" variant="secondary" onClick={() => choose('')}>Remove image</Button>}>
    {value && <div className={styles.serviceImagePreview}><Image src={value} alt={`${name || 'Service'} image`} width={640} height={360} unoptimized />{selected && <a href={selected.source} target="_blank" rel="noopener noreferrer">Photo on Pexels</a>}</div>}
    <div className={styles.uploadField} style={eventImage ? { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.md } : undefined}>
      <Button type="button" variant="secondary" size="sm" onClick={() => fileInput.current?.click()}><Upload size={16} aria-hidden="true" />{eventImage ? value ? 'Replace image' : 'Upload image' : 'Upload service image'}</Button>
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => { upload(event.target.files?.[0]); event.target.value = '' }} />
      <p className={styles.uploadHint}>PNG, JPEG or WebP, under 5 MB.</p>
      {eventImage && value && <Button type="button" size="sm" variant="ghost" onClick={() => choose('')}>Remove image</Button>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </div>
    {uploading && <p role="status">Uploading image…</p>}
    {fileName && value && <p role="status">Uploaded: {fileName}</p>}
    {!eventImage && <>
    <div className={styles.materialEditorHeader}>
      {suggested.length > 0 && <ControlButton type="button" kind="link" onClick={() => setBrowse(!browse)}>{browse ? 'Show suggestions' : 'Browse all images'}</ControlButton>}
    </div>
    <div className={styles.serviceImageChoices} role="group" aria-label="Service image library">{images.map(image => <ControlButton key={image.id} type="button" kind="toggle" className={styles.serviceImageChoice} selected={value === image.src} aria-pressed={value === image.src} aria-label={`Use ${image.title}`} onClick={() => choose(image.src)}>
      <Image src={image.src} alt="" width={240} height={135} unoptimized /><span>{image.title}</span>
    </ControlButton>)}</div>
    <p className={styles.sectionDescription}>Photos from Pexels · <a href="https://www.pexels.com/license/" target="_blank" rel="noopener noreferrer">License</a></p>
    </>}
  </DenseSectionPanel>
}
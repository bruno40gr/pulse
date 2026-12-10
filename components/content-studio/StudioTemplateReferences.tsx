'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { SurfacePanel } from '@/components/ui/SurfacePanel'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { brandImageTypes, maxBrandImageBytes } from '@/lib/brand-portal'
import { pastedImage } from '@/lib/clipboard-image'
import { colors, spacing } from '@/lib/tokens'
import styles from './studio.module.css'

export type TemplateSource = { title: string; file: File; preview: string }
type ReferenceRow = TemplateSource & { key: string }

export default function StudioTemplateReferences({ onGenerate }: {
  onGenerate: (source: TemplateSource) => void
}) {
  const [rows, setRows] = useState<ReferenceRow[]>([])
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const localUrls = useRef(new Set<string>())
  useEffect(() => {
    const urls = localUrls.current
    return () => { urls.forEach(url => URL.revokeObjectURL(url)); urls.clear() }
  }, [])

  const addFiles = (files: Iterable<File>) => {
    const next: ReferenceRow[] = []
    let invalid = false
    for (const file of files) {
      if (!brandImageTypes.includes(file.type) || file.size === 0 || file.size > maxBrandImageBytes) { invalid = true; continue }
      const preview = URL.createObjectURL(file)
      localUrls.current.add(preview)
      next.push({ key: crypto.randomUUID(), file, preview, title: file.name.replace(/\.[^.]+$/, '').trim().slice(0, 120) || 'Reference design' })
    }
    setRows(previous => [...previous, ...next])
    setError(invalid ? 'Choose JPG, PNG, or WebP images up to 4 MB.' : '')
  }

  return <SurfacePanel appearance="flat" style={{ display: 'grid', gap: spacing.lg }}>
    {!rows.length && <div className={styles.referenceDrop} tabIndex={0} aria-label="Drop or paste design images" onDragOver={event => event.preventDefault()}
      onDrop={event => { event.preventDefault(); addFiles(event.dataTransfer.files) }}
      onPaste={event => {
        const photo = pastedImage(event.clipboardData)
        if (photo) { event.preventDefault(); addFiles([photo]) }
      }}>
      <Button variant="secondary" onClick={() => fileInput.current?.click()}>Upload references</Button>
      <p>Paste or drag and drop images here.</p>
      <input type="file" ref={fileInput} accept={brandImageTypes.join(',')} hidden multiple onChange={event => {
        if (event.target.files) addFiles(event.target.files)
        event.target.value = ''
      }} />
    </div>}
    {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
    {!!rows.length && <>
      <p className={styles.small} style={{ margin: 0 }}>Only use references you have permission to share with an AI provider.</p>
      <ul className={styles.list} style={{ margin: 0 }}>{rows.map(row => <li key={row.key}>
        <DenseSectionPanel title={row.title} actions={<div className={styles.contentActions}>
          <Button size="sm" variant="ghost" onClick={() => {
            if (localUrls.current.delete(row.preview)) URL.revokeObjectURL(row.preview)
            setRows(previous => previous.filter(item => item.key !== row.key))
          }}>Remove reference</Button>
          <Button size="sm" onClick={() => onGenerate(row)}>Generate template</Button>
        </div>}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Local reference. */}
          <img className={styles.referenceThumbnail} src={row.preview} alt="" />
        </DenseSectionPanel>
      </li>)}</ul>
    </>}
  </SurfacePanel>
}

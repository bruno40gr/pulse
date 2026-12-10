'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { SurfacePanel } from '@/components/ui/SurfacePanel'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { brandImageTypes, maxBrandImageBytes, type BrandReference } from '@/lib/brand-portal'
import { pastedImage } from '@/lib/clipboard-image'
import { templateCategories, type TemplateCategory } from '@/lib/flyer-templates'
import { colors, spacing } from '@/lib/tokens'
import styles from './studio.module.css'

export type TemplateSource = { title: string; categories: TemplateCategory[]; file?: File; reference?: Pick<BrandReference, 'id' | 'revision' | 'title'> }
type ReferenceRow = TemplateSource & { key: string; preview: string }

export function TemplateCategoryChoices({ value, onChange, disabled }: {
  value: TemplateCategory[]; onChange: (value: TemplateCategory[]) => void; disabled?: boolean
}) {
  return <fieldset disabled={disabled} className={styles.templateCategoryChoices}>
    <legend>Categories</legend>
    {templateCategories.map(({ id, label }) => <label key={id}>
      <input type="checkbox" checked={value.includes(id)} onChange={event => onChange(event.target.checked ? [...value, id] : value.filter(category => category !== id))} /> {label}
    </label>)}
  </fieldset>
}

export default function StudioTemplateReferences({ onEdit }: {
  onEdit: (source: TemplateSource) => void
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
      next.push({ key: crypto.randomUUID(), file, preview, title: file.name.replace(/\.[^.]+$/, '').trim().slice(0, 120) || 'Reference design', categories: [] })
    }
    setRows(previous => [...previous, ...next])
    setError(invalid ? 'Choose JPG, PNG, or WebP images up to 4 MB.' : '')
  }

  return <SurfacePanel appearance="flat" style={{ display: 'grid', gap: spacing.lg }}>
    <div className={styles.referenceDrop} tabIndex={0} aria-label="Drop or paste design images" onDragOver={event => event.preventDefault()}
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
    </div>
    {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
    {!!rows.length && <ul className={styles.list}>{rows.map(row => <li key={row.key}>
      <DenseSectionPanel title={row.title} actions={<Button size="sm" onClick={() => onEdit(row)}>Edit template</Button>}>
        <div className={styles.referenceUploadRow}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Local or authenticated reference. */}
          <img src={row.preview} alt="" />
          <TemplateCategoryChoices value={row.categories} onChange={categories => setRows(previous => previous.map(item => item.key === row.key ? { ...item, categories } : item))} />
          <Button size="sm" variant="ghost" onClick={() => {
            if (localUrls.current.delete(row.preview)) URL.revokeObjectURL(row.preview)
            setRows(previous => previous.filter(item => item.key !== row.key))
          }}>Remove reference</Button>
        </div>
      </DenseSectionPanel>
    </li>)}</ul>}
  </SurfacePanel>
}

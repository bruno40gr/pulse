'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Redo2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { ColorSwatch } from '@/components/ui/ColorSwatch'
import { ControlButton } from '@/components/ui/ControlButton'
import { Input } from '@/components/ui/Input'
import { Notice } from '@/components/ui/Notice'
import { SlidePanelHeader } from '@/components/ui/SlidePanelHeader'
import { SlidePanelContent } from '@/components/ui/SlidePanelContent'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { colors, interaction, spacing, typography } from '@/lib/tokens'
import type { BrandContext } from '@/lib/brand-portal'
import { brandSwatches, logoSizes, studioPaletteChoices } from '@/lib/studio-refinement'
import { resolveBrandPalette, resolvePrototypeFormat, type PrototypePhoto } from '@/lib/studio-image-prototype'
import { selection, type Box, type CopyField, type Point } from '@/lib/studio-selective-edits'
import { Checkbox } from '@/components/ui/Checkbox'
import { adaptEdits, applyEdits, checkPhotos, decode, drawEdits, editedBrief, letteringEdit, logoEdit, photoPatch,
  type Artwork, type Edit } from '@/lib/studio-edit-session'
import StudentPhotoPicker from './StudentPhotoPicker'
import styles from './ImageStudioPrototype.module.css'

const tools = ['Copy', 'Photo', 'Color', 'Logo'] as const
const fields = { headline: 'Headline', supportingText: 'Supporting text', ctaLabel: 'Button', footerText: 'Footer' }
const row = { display: 'flex', alignItems: 'center', justifyContent: 'flex-start', flexWrap: 'wrap', gap: spacing.sm } as const
const initialCrop = { x: 50, y: 50, zoom: 100 }

export default function SelectiveEditor({ source, sizes, tenant, brand, upload, onSave, onCancel }: {
  sizes: Artwork[]; source: Artwork; tenant: string; brand?: BrandContext; upload: (file: File) => PrototypePhoto
  onSave: (result: Artwork, others: Artwork[]) => void; onCancel: () => void
}) {
  const original = source.original ?? source
  const [tool, setTool] = useState<typeof tools[number]>('Copy')
  const [edits, setEdits] = useState<Edit[]>(source.edits ?? [])
  const [allSizes, setAllSizes] = useState(false)
  const [review, setReview] = useState<Artwork[]>()
  const prior = source.edits ?? []
  const changes = edits.slice(prior.length)
  const transferable = changes.length > 0 && prior.every((edit, i) => edits[i] === edit) && !changes.some(edit => edit.kind === 'lettering')
  const [redo, setRedo] = useState<Edit[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [box, setBox] = useState<Box>()
  const [field, setField] = useState<CopyField>('headline')
  const [text, setText] = useState(source.brief.headline)
  const [photo, setPhoto] = useState<{ entry: PrototypePhoto; image: HTMLImageElement }>()
  const [photoIndex, setPhotoIndex] = useState(0)
  const [crop, setCrop] = useState(initialCrop)
  const [library, setLibrary] = useState(false)
  const [preview, setPreview] = useState<HTMLCanvasElement>()
  const [base, setBase] = useState<HTMLImageElement>()
  const [color, setColor] = useState('')
  const [point, setPoint] = useState<Point>()
  const [tolerance, setTolerance] = useState(30)
  const [dirty, setDirty] = useState(false)
  const drag = useRef<Point | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const brief = editedBrief(original.brief, edits)
  const format = resolvePrototypeFormat(brief)
  const palette = resolveBrandPalette(brand, brief.paletteKey)
  const swatches = [...new Set([...studioPaletteChoices(brand).flatMap(p => p.colors), ...brandSwatches(brand).map(item => item.hex)])]
  const disabled = !!busy || !preview
  useEffect(() => {
    let stale = false
    void decode(original.dataUrl).then(image => { if (!stale) setBase(image) }).catch(() => setError('Could not open the original image.'))
    return () => { stale = true }
  }, [original.dataUrl])

  useEffect(() => {
    if (!base) return
    let stale = false
    void drawEdits(base, edits).then(result => {
      if (stale) return
      setPreview(result)
    }).catch(failure => { if (!stale) setError(failure.message) })
    return () => { stale = true }
  }, [base, edits])

  useEffect(() => {
    const target = canvas.current
    if (!target || !preview) return
    target.width = preview.width
    target.height = preview.height
    const ctx = target.getContext('2d')
    if (!ctx) return
    ctx.drawImage(preview, 0, 0)
    setPainted(true)
    if (tool === 'Photo' && photo && box && !drag.current) {
      ctx.drawImage(photoPatch(photo.image, box, crop.zoom / 100, crop.x, crop.y), box.x, box.y)
    }
  }, [preview, photo, crop, box, tool])

  const reset = () => {
    setError(''); setBox(undefined); setPhoto(undefined); setPoint(undefined); setCrop(initialCrop)
  }
  const update = (list: Edit[], future: Edit[] = []) => {
    reset()
    setPreview(undefined)
    setReview(undefined)
    setEdits(list)
    setDirty(true)
    setRedo(future)
    setText(editedBrief(original.brief, list)[field])
  }
  const append = (edit: Edit) => update([...edits, edit])
  const attempt = async (label: string, action: () => Promise<void>) => {
    if (busy) return
    setBusy(label)
    setError('')
    try { await action() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Edit unavailable. Your original is unchanged.') }
    finally { setBusy('') }
  }
  const choose = (entry: PrototypePhoto) => void attempt('Opening photo…', async () => {
    await checkPhotos(source, [entry])
    const image = await decode(entry.url)
    setPhoto({ entry, image })
    setCrop(initialCrop)
  })
  const coords = (event: PointerEvent<HTMLCanvasElement>) => {
    const el = event.currentTarget, rect = el.getBoundingClientRect()
    return {
      x: Math.min(el.width - 1, Math.max(0, Math.floor((event.clientX - rect.left) * el.width / rect.width))),
      y: Math.min(el.height - 1, Math.max(0, Math.floor((event.clientY - rect.top) * el.height / rect.height))),
    }
  }
  const finish = (event: PointerEvent<HTMLCanvasElement>) => {
    const start = drag.current
    drag.current = null
    if (!start) return
    const area = selection(start, coords(event))
    if (area.width < 8 || area.height < 8) { setBox(undefined); setError('Drag across the area you want to change.'); return }
    setBox(area)
  }
  const pending = (tool === 'Photo' && !!photo) || (tool === 'Copy' && text !== brief[field]) ||
    (tool === 'Color' && !!point && !!color)
  const [painted, setPainted] = useState(false)
  const [closing, setClosing] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const workspace = useRef<HTMLDivElement>(null)
  const finishEdit = (result?: Artwork) => {
    if (timer.current) return
    const done = () => result ? onSave(result, review ?? []) : onCancel()
    if (!workspace.current || getComputedStyle(workspace.current).transitionDuration === '0s') return done()
    setClosing(true)
    timer.current = setTimeout(done, 220)
  }
  useEffect(() => {
    workspace.current?.focus({ preventScroll: true })
    return () => clearTimeout(timer.current)
  }, [])
  const save = () => void attempt('Saving…', async () => {
    if (!preview) return
    await checkPhotos(source, brief.photos)
    if (allSizes && transferable && !review) {
      const others: Artwork[] = []
      for (const item of sizes) {
        if (item !== source) others.push(await adaptEdits(source, item, changes, tenant))
      }
      setReview(others)
      return
    }
    if (review) for (const item of review) await checkPhotos(item, item.brief.photos)
    finishEdit(applyEdits(source, edits, preview))
  })
  const hint = tool === 'Copy' ? 'Drag around the words you want to replace.' : tool === 'Photo'
    ? 'Drag over the photo. Everything inside the box will be replaced.'
    : tool === 'Color' ? 'Tap a solid area, then choose its new color.' : ''
  return <div className={styles.editHost}>
    <div className={styles.editWorkspace} ref={workspace} data-closing={closing} tabIndex={-1} inert={closing}
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy && !library && !event.defaultPrevented) finishEdit()
      }}>
    <div className={styles.editStage}>
    <div style={{ position: 'relative', maxWidth: '100%', lineHeight: 0 }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Keep the current artwork visible until the canvas is ready. */}
      {!painted && <img src={source.dataUrl} alt="" style={{ display: 'block', maxHeight: 'var(--art-height)', maxWidth: '100%' }} />}
      <canvas ref={canvas} aria-label="Design preview" style={{ display: painted ? 'block' : 'none', maxHeight: 'var(--art-height)', maxWidth: '100%', touchAction: 'none', cursor: tool === 'Logo' ? 'default' : 'crosshair' }}
        onPointerDown={e => {
          if (disabled || !e.isPrimary || tool === 'Logo') return
          setError('')
          if (tool === 'Color') { setPoint(coords(e)); return }
          drag.current = coords(e)
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={e => { if (drag.current && e.isPrimary) setBox(selection(drag.current, coords(e))) }}
        onPointerCancel={() => { drag.current = null; setBox(undefined) }}
        onPointerUp={event => { if (event.isPrimary) finish(event) }} />
      {box && preview && <span aria-hidden style={{ position:'absolute', pointerEvents:'none', outline: '2px solid ' + interaction.selected,
        boxShadow: 'inset 0 0 0 1px white', left: box.x / preview.width * 100 + '%', top: box.y / preview.height * 100 + '%',
        width: box.width / preview.width * 100 + '%', height: box.height / preview.height * 100 + '%' }} />}
      {point && preview && <span aria-hidden style={{ position:'absolute', pointerEvents:'none', width:12, height:12, borderRadius:'50%',
        border:'2px solid white', outline:'1px solid black', transform:'translate(-50%,-50%)', left:point.x / preview.width * 100 + '%', top:point.y / preview.height * 100 + '%' }} />}
    </div>
    </div>
    <div className={styles.editRail}>
    <aside className={styles.editPanel} aria-label="Edit design" style={{ background: colors.surface, border: '1px solid ' + colors.borderLight }}>
      <SlidePanelHeader title="Edit design" compact onClose={() => { if (!busy) finishEdit() }}
        actions={<>
      <Button size="sm" variant="ghost" aria-label="Undo" disabled={!!busy || !edits.length}
        onClick={() => update(edits.slice(0,-1), [...redo, edits[edits.length - 1]])}><Undo2 size={16} /></Button>
      <Button size="sm" variant="ghost" aria-label="Redo" disabled={!!busy || !redo.length}
        onClick={() => update([...edits, redo[redo.length - 1]], redo.slice(0,-1))}><Redo2 size={16} /></Button>
        </>} />
      {sizes.length > 1 && <div style={{ display: 'grid', gap: spacing.xs, padding: spacing.lg, flexShrink: 0, borderBottom: `1px solid ${colors.borderLight}` }}>
        <Checkbox label="Apply to all sizes" disabled={!!busy || (dirty && !transferable && !allSizes)} checked={allSizes}
          onChange={event => { setAllSizes(event.target.checked); setReview(undefined) }} />
        {dirty && !transferable && <span style={typography.bodySmall}>AI lettering and undoing previous saves apply to this size only.</span>}
      </div>}
      <SlidePanelContent tone="default" density="compact">
    <div style={row} role="group" aria-label="Edit design">
      {tools.map(name => <ControlButton key={name} kind="toggle" selected={tool === name} aria-pressed={tool === name}
        disabled={!!busy || (name === 'Logo' && !source.master)} onClick={() => { if (tool !== name) { reset(); setText(brief[field]); setTool(name) } }}>{name}</ControlButton>)}
    </div>
    {error && <Notice variant="error">{error}</Notice>}
    {(hint || busy) && <span role="status" style={{ ...typography.bodySmall, color:colors.textSecondary }}>{busy || hint}</span>}
    <fieldset disabled={disabled} style={{ display:'grid', gap:spacing.md, border:0, padding:0, margin:0, width:'100%', minWidth:0 }}>
      {tool === 'Copy' && <>
        <Select label="Text to edit" value={field} onChange={e => {
          const key = e.target.value as CopyField
          setField(key); setText(brief[key])
        }}>{Object.entries(fields).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</Select>
        <Textarea label="Replacement text" rows={2} value={text} onChange={e => setText(e.target.value)}
          maxLength={field === 'headline' ? 100 : field === 'supportingText' ? 240 : 140} />
        <div style={row}>
          <Button variant="secondary" disabled={!box || text === brief[field] || (!text.trim() && field === 'headline')} onClick={() => {
            if (!box || !preview) return
            const edit: Edit = { kind:'copy', field, box, text, font: field === 'headline' ? palette.headingFont : palette.bodyFont,
              align: field === 'ctaLabel' ? 'center' : 'left' }
            void attempt('Checking text…', async () => {
              if (!base) return
              await drawEdits(base, [...edits, edit])
              append(edit)
            })
          }}>Apply text</Button>
          {source.master && <Button variant="secondary" disabled={allSizes || !box || text === brief[field] || (!text.trim() && field === 'headline')}
            onClick={() => void attempt('Editing with AI…', async () => {
              if (box && preview) append(await letteringEdit({ ...source, original, brief }, tenant, preview, box, field, text))
            })}>Edit with AI</Button>}
        </div>
        <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>
          Apply text works on plain backgrounds.{source.master && (allSizes ? ' Edit with AI is available for one size at a time.' : ' Edit with AI sends the selected area and uses your AI allowance.')}
        </span>
      </>}
      {tool === 'Color' && <>
        <div style={row}>{swatches.map(hex => <ColorSwatch key={hex} color={hex} label={hex} selected={color === hex} onClick={() => setColor(hex)} />)}
          <input type="color" aria-label="Custom color" value={color || '#000000'} onChange={e => setColor(e.target.value)} />
        </div>
        <Input label="Color range" style={{accentColor:interaction.selected}} type="range" min={0} max={70} value={tolerance} onChange={e => setTolerance(Number(e.target.value))} />
        <div style={row}><Button variant="secondary" disabled={!point || !color} onClick={() => { if (point) append({kind:'color',point,color,tolerance}) }}>Apply color</Button></div>
      </>}
      {tool === 'Logo' && <div style={row}>{[...logoSizes, {key:'off' as const,label:'Hide logo'}].map(({key,label}) => {
        const active = (brief.includeLogo ? brief.logoSize : 'off') === key
        return <ControlButton key={key} kind="toggle" selected={active} aria-pressed={active}
          onClick={() => { if (!disabled && !active) void attempt('Updating logo…', async () => append(await logoEdit(original, tenant, key))) }}>{label}</ControlButton>
      })}</div>}
      {tool === 'Photo' && <>
        {brief.photos.length > 1 && <Select label="Photo to replace" value={photoIndex} onChange={e => setPhotoIndex(Number(e.target.value))}>
          {brief.photos.map((item, i) => <option key={item.id} value={i}>{item.title}</option>)}
        </Select>}
        <div style={row}>
          {tenant && format && <Button variant="secondary" onClick={() => setLibrary(true)}>Photo library</Button>}
          <Button variant="secondary" onClick={() => input.current?.click()}>Upload photo</Button>
          <input hidden ref={input} type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            try { choose(upload(file)) } catch (failure) { setError((failure as Error).message) }
          }} />
        </div>
        {photo && <><div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:spacing.sm}}>
          {(['zoom','x','y'] as const).map(k => <Input key={k} type="range" style={{accentColor:interaction.selected}} label={{zoom:'Zoom',x:'Horizontal',y:'Vertical'}[k]}
            min={k==='zoom'?100:0} max={k==='zoom'?300:100} value={crop[k]} onChange={e => setCrop({...crop,[k]:Number(e.target.value)})} />)}
        </div>
        <div style={row}><Button disabled={!box} variant="secondary" onClick={() => {
          if (!box) return
          const patch = photoPatch(photo.image, box, crop.zoom / 100, crop.x, crop.y).toDataURL()
          append({kind:'photo',crop,photo:photo.entry,box,patch,index:photoIndex})
        }}>Apply photo</Button></div></>}
      </>}
    </fieldset>
    {review && <>
      <span role="status" style={typography.bodySmall}>Check placement in each size before saving.</span>
      {review.map(item => <div key={item.brief.formatId}>
        <span style={typography.bodySmall}>{item.width} × {item.height}</span>
        {/* eslint-disable-next-line @next/next/no-img-element -- Local canvas preview. */}
        <img src={item.dataUrl} alt={item.width + ' × ' + item.height + ' preview'} style={{ display: 'block', width: '100%', maxHeight: 320, objectFit: 'contain' }} />
      </div>)}
    </>}
      </SlidePanelContent>
    <div style={{ ...row, justifyContent:'flex-end', padding:spacing.md, borderTop:'1px solid ' + colors.borderLight }}>
      <Button variant="ghost" disabled={!!busy} onClick={() => finishEdit()}>Cancel</Button>
      <Button disabled={disabled || !dirty || pending || (allSizes && !transferable)} onClick={save}>{review ? 'Save all sizes' : allSizes && transferable ? 'Preview all sizes' : 'Save changes'}</Button>
    </div>
    </aside>
    </div>
    </div>
    {library && format && <StudentPhotoPicker tenant={tenant} requestedUse={format.use} portrait={!!box && box.height > box.width}
      keepFullFrame onClose={() => setLibrary(false)} onChoose={({url,title}) => {
        setLibrary(false); choose({id:crypto.randomUUID(),url,title,source:'library'})
      }} />}
  </div>
}

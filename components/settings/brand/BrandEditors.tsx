'use client'

import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { LoadingButton } from '@/components/ui/LoadingButton'
import { Select } from '@/components/ui/Select'
import { SlidePanel } from '@/components/ui/SlidePanel'
import { SlidePanelActionBar } from '@/components/ui/SlidePanelActionBar'
import { SlidePanelContent } from '@/components/ui/SlidePanelContent'
import { SlidePanelHeader } from '@/components/ui/SlidePanelHeader'
import { Textarea } from '@/components/ui/Textarea'
import { Markdown, MarkdownBlocks } from '@/components/ui/Markdown'
import { excerptMarkdown } from '@/lib/markdown'
import { brandColorFields, brandColorPattern, brandFontStack, brandFonts, maxBrandPalettes, maxPaletteColors, minPaletteColors, requestBrandSource, type BrandDesign, type BrandPalette } from '@/lib/brand-portal'
import { brandColors, type BrandWriting } from '@/lib/brand-book'
import { useIsMobile } from '@/lib/useMediaQuery'
import { colors, radius, spacing, typography } from '@/lib/tokens'

const stack = { display: 'grid', gap: spacing.lg, minWidth: 0 } as const
const font = (name: string) => brandFontStack(name || '', typography.fontSans)

/** One editing context at a time: shared slide-over, header, and a single action row. */
export function BrandPanel({ title, onClose, onSave, saving, dirty, saveLabel = 'Save changes', error, children }: {
  title: string
  onClose: () => void
  onSave: () => void
  saving: boolean
  dirty: boolean
  saveLabel?: string
  error?: string
  children: ReactNode
}) {
  const mobile = useIsMobile(820)
  return <SlidePanel isOpen onClose={saving ? () => {} : onClose} ariaLabel={title}>
    <SlidePanelHeader title={title} onClose={onClose} />
    <SlidePanelContent density="compact">
      <div style={{ ...stack, paddingBottom: spacing.xl }}>
        {children}
        {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
      </div>
    </SlidePanelContent>
    <SlidePanelActionBar isMobile={mobile}>

      <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
      <LoadingButton loading={saving} loadingLabel="Saving…" onClick={onSave} disabled={saving || !dirty}>{saving ? 'Saving…' : saveLabel}</LoadingButton>
    </SlidePanelActionBar>
  </SlidePanel>
}

export function LogosEditor({ tenant, initial, onClose, onSave }: {
  tenant: string
  initial: { light: string; dark: string }
  onClose: () => void
  onSave: (logos: { light: string; dark: string }) => Promise<void>
}) {
  const [draft, setDraft] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState<'light' | 'dark' | ''>('')
  const [error, setError] = useState('')
  const dirty = draft.light !== initial.light || draft.dark !== initial.dark

  const upload = async (file: File, variant: 'light' | 'dark') => {
    setUploading(variant); setError('')
    try {
      const form = new FormData()
      form.set('file', file)
      const response = await fetch(`/api/account/email-signoff/logo?tenant=${encodeURIComponent(tenant)}&scope=brand`, { method: 'POST', body: form })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setDraft(current => ({ ...current, [variant]: data.url }))
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The logo could not be uploaded.') }
    finally { setUploading('') }
  }

  const save = async () => {
    setSaving(true); setError('')
    try { await onSave(draft) } catch (failure) { setError(failure instanceof Error ? failure.message : 'The logos could not be saved.') }
    finally { setSaving(false) }
  }

  const variant = (key: 'light' | 'dark', label: string, background: string) => <div style={{ ...stack, gap: spacing.sm }}>
    <Input label={`${label} logo URL`} type="url" maxLength={2048} value={draft[key]}
      placeholder="https://yourbrand.com/logo.png"
      onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} />
    <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' }}>
      <Button variant="secondary" size="sm" type="button" onClick={() => document.getElementById(`logo-upload-${key}`)?.click()}
        disabled={!!uploading || saving}>{uploading === key ? 'Uploading…' : `Upload ${label.toLowerCase()} logo`}</Button>
      {draft[key] && <Button variant="ghost" size="sm" type="button" onClick={() => setDraft(current => ({ ...current, [key]: '' }))}
        disabled={!!uploading || saving}>Remove</Button>}
      <input id={`logo-upload-${key}`} type="file" accept="image/png,image/jpeg,image/webp" hidden
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void upload(file, key)
        }} />
    </div>
    {draft[key] && <div style={{ padding: spacing.lg, borderRadius: radius.md, background, border: `1px solid ${colors.border}`, display: 'flex', justifyContent: 'center' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={draft[key]} alt={`${label} logo preview`} style={{ maxWidth: '100%', maxHeight: 64, objectFit: 'contain' }} />
    </div>}
  </div>

  return <BrandPanel title="Edit logos" onClose={onClose} onSave={() => void save()} saving={saving} dirty={dirty} error={error}>
    {variant('light', 'Light background', colors.surface)}
    {variant('dark', 'Dark background', colors.espresso)}
  </BrandPanel>
}

export function ColorsEditor({ initial, onClose, onSave }: {
  initial: BrandDesign
  onClose: () => void
  onSave: (design: BrandDesign) => Promise<void>
}) {
  const [design, setDesign] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = JSON.stringify(design) !== JSON.stringify(initial)

  const setHex = (key: string, value: string) => setDesign(current => {
    const hex = value.toUpperCase()
    if (key.startsWith('extra-')) {
      const index = Number(key.slice('extra-'.length))
      return { ...current, extraColors: current.extraColors.map((color, position) => position === index ? { ...color, hex } : color) }
    }
    return { ...current, [key]: hex } as BrandDesign
  })
  const setName = (index: number, name: string) => setDesign(current => ({
    ...current, extraColors: current.extraColors.map((color, position) => position === index ? { ...color, name } : color),
  }))

  const colorRow = (key: string, name: string, hex: string, extraIndex?: number) => <div key={key} style={{ ...stack, gap: spacing.sm, paddingBottom: spacing.md, borderBottom: `1px solid ${colors.borderLight}` }}>
    {extraIndex !== undefined
      ? <Input label="Color name" maxLength={40} value={name} onChange={event => setName(extraIndex, event.target.value)} />
      : <span style={{ ...typography.label, color: colors.text }}>{name}</span>}
    <div style={{ display: 'flex', gap: spacing.md, alignItems: 'end', flexWrap: 'wrap' }}>
      <input aria-label={`${name || 'Color'} picker`} type="color" value={brandColorPattern.test(hex) ? hex : '#000000'}
        onChange={event => setHex(key, event.target.value)}
        style={{ width: 44, height: 42, padding: 2, border: `1px solid ${colors.border}`, borderRadius: radius.sm, background: colors.surface, cursor: 'pointer' }} />
      <div style={{ flex: '1 1 140px', minWidth: 0 }}>
        <Input label="HEX" maxLength={7} value={hex} placeholder="#17324D" onChange={event => setHex(key, event.target.value)} />
      </div>
      <span role="img" aria-label={`${name || 'Color'} preview`} style={{ width: 42, height: 42, borderRadius: radius.sm, border: `1px solid ${colors.border}`,
        background: brandColorPattern.test(hex) ? hex : colors.surfaceMuted }} />
      {extraIndex !== undefined && <Button variant="ghost" size="sm" type="button" aria-label={`Remove ${name || 'color'}`}
        onClick={() => setDesign(current => ({ ...current, extraColors: current.extraColors.filter((_, position) => position !== extraIndex) }))}>
        <Trash2 size={14} />
      </Button>}
    </div>
  </div>

  const save = async () => {
    setSaving(true); setError('')
    try { await onSave(design) } catch (failure) { setError(failure instanceof Error ? failure.message : 'The colors could not be saved.') }
    finally { setSaving(false) }
  }

  return <BrandPanel title="Edit brand colors" onClose={onClose} onSave={() => void save()} saving={saving} dirty={dirty} error={error}>
    {brandColorFields.map(({ key, label }) => colorRow(key, label, design[key]))}
    {design.extraColors.map((color, index) => colorRow(`extra-${index}`, color.name, color.hex, index))}
    <div><Button variant="secondary" size="sm" type="button" onClick={() => setDesign(current => ({
      ...current, extraColors: [...current.extraColors, { name: '', hex: '' }],
    }))}><Plus size={14} />Add color</Button></div>
  </BrandPanel>
}


export function TypographyEditor({ initial, onClose, onSave }: {
  initial: BrandDesign
  onClose: () => void
  onSave: (design: BrandDesign) => Promise<void>
}) {
  const [design, setDesign] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = design.headingFont !== initial.headingFont || design.bodyFont !== initial.bodyFont

  const choice = (key: 'headingFont' | 'bodyFont', label: string) => {
    const value = design[key]
    const options = [...new Set([...brandFonts, ...(value ? [value] : [])])]
    return <Select label={label} value={value} style={{ fontFamily: font(value) }}
      onChange={event => setDesign(current => ({ ...current, [key]: event.target.value }))}>
      <option value="">Default font</option>
      {options.map(name => <option key={name} value={name} style={{ fontFamily: font(name) }}>{name}</option>)}
    </Select>
  }

  const save = async () => {
    setSaving(true); setError('')
    try { await onSave(design) } catch (failure) { setError(failure instanceof Error ? failure.message : 'The fonts could not be saved.') }
    finally { setSaving(false) }
  }

  return <BrandPanel title="Edit typography" onClose={onClose} onSave={() => void save()} saving={saving} dirty={dirty} error={error}>
    {choice('headingFont', 'Heading font')}
    <div style={{ fontFamily: font(design.headingFont), fontSize: typography.size3xl, fontWeight: typography.weightBold, lineHeight: 1.05, color: colors.text }}>
      JOIN THE BAND
    </div>
    {choice('bodyFont', 'Body font')}
    <p style={{ margin: 0, fontFamily: font(design.bodyFont), fontSize: typography.sizeMd, lineHeight: 1.65, color: colors.text }}>
      Make music, meet new friends and discover what you’re capable of.
    </p>
  </BrandPanel>
}

export function VisualEditor({ initial, onClose, onSave }: {
  initial: BrandDesign
  onClose: () => void
  onSave: (design: BrandDesign) => Promise<void>
}) {
  const [rules, setRules] = useState(initial.layoutRules ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = rules !== (initial.layoutRules ?? '')

  const save = async () => {
    setSaving(true); setError('')
    try { await onSave({ ...initial, layoutRules: rules }) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The guidelines could not be saved.') }
    finally { setSaving(false) }
  }

  return <BrandPanel title="Edit visual guidelines" onClose={onClose} onSave={() => void save()} saving={saving} dirty={dirty} error={error}>
    <Textarea label="Visual guidelines" rows={12} maxLength={10000} value={rules}
      hint="Layout, typography treatment, photography and colour rules Studio should follow. Headings, lists and emphasis are formatted automatically."
      onChange={event => setRules(event.target.value)} />
    {rules.trim() && <div style={{ padding: spacing.lg, border: `1px solid ${colors.border}`, borderRadius: radius.md }}>
      <Markdown text={rules} />
    </div>}
  </BrandPanel>
}


export function PalettesEditor({ initial, onClose, onSave }: {
  initial: BrandDesign
  onClose: () => void
  onSave: (design: BrandDesign) => Promise<void>
}) {
  const [palettes, setPalettes] = useState<BrandPalette[]>(initial.palettes ?? [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = JSON.stringify(palettes) !== JSON.stringify(initial.palettes ?? [])
  const saved = brandColors(initial).filter(color => brandColorPattern.test(color.hex))

  const edit = (index: number, patch: Partial<BrandPalette>) => setPalettes(current =>
    current.map((palette, position) => position === index ? { ...palette, ...patch } : palette))
  const move = (index: number, position: number, offset: number) => {
    const colors = [...palettes[index].colors]
    const target = position + offset
    if (target < 0 || target >= colors.length) return
    ;[colors[position], colors[target]] = [colors[target], colors[position]]
    edit(index, { colors })
  }

  const save = async () => {
    for (const [index, palette] of palettes.entries()) {
      if (!palette.name.trim()) { setError(`Give palette ${index + 1} a name.`); return }
      if (palette.colors.length < minPaletteColors || palette.colors.length > maxPaletteColors) {
        setError(`Use between ${minPaletteColors} and ${maxPaletteColors} colours in ${palette.name}.`); return
      }
      if (palette.colors.some(color => !brandColorPattern.test(color))) { setError(`Every colour in ${palette.name} needs a six-digit HEX value.`); return }
    }
    setSaving(true); setError('')
    try { await onSave({ ...initial, palettes }) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The palettes could not be saved.') }
    finally { setSaving(false) }
  }

  return <BrandPanel title="Edit color palettes" onClose={onClose} onSave={() => void save()} saving={saving} dirty={dirty} error={error}>
    {palettes.map((palette, index) => <div key={index} style={{ ...stack, gap: spacing.md, padding: spacing.lg, border: `1px solid ${colors.border}`, borderRadius: radius.md }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: spacing.md }}>
        <Input label="Palette name" maxLength={40} value={palette.name} onChange={event => edit(index, { name: event.target.value })} />
        <Input label="Program or category" maxLength={40} value={palette.program} onChange={event => edit(index, { program: event.target.value })} />
      </div>
      <div style={{ display: 'flex', height: 40, overflow: 'hidden', borderRadius: radius.sm, border: `1px solid ${colors.border}` }}>
        {palette.colors.map((hex, position) => <span key={position} style={{ flex: '1 1 0', background: brandColorPattern.test(hex) ? hex : colors.surfaceMuted }} />)}
      </div>
      <div style={{ ...stack, gap: spacing.sm }}>
        {palette.colors.map((hex, position) => <div key={position} style={{ display: 'flex', gap: spacing.sm, alignItems: 'end', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 150px', minWidth: 0 }}>
            <Select label={`Colour ${position + 1}`} value={saved.some(color => color.hex === hex) ? hex : ''}
              onChange={event => { if (event.target.value) edit(index, { colors: palette.colors.map((item, at) => at === position ? event.target.value : item) }) }}>
              <option value="">Custom HEX</option>
              {saved.map(color => <option key={color.key} value={color.hex}>{color.name} · {color.hex}</option>)}
            </Select>
          </div>
          <div style={{ flex: '0 1 120px', minWidth: 0 }}>
            <Input label="HEX" maxLength={7} value={hex}
              onChange={event => edit(index, { colors: palette.colors.map((item, at) => at === position ? event.target.value.toUpperCase() : item) })} />
          </div>
          <Button variant="ghost" size="sm" type="button" aria-label={`Move colour ${position + 1} up`} disabled={position === 0} onClick={() => move(index, position, -1)}><ArrowUp size={14} /></Button>
          <Button variant="ghost" size="sm" type="button" aria-label={`Move colour ${position + 1} down`} disabled={position === palette.colors.length - 1} onClick={() => move(index, position, 1)}><ArrowDown size={14} /></Button>
          <Button variant="ghost" size="sm" type="button" aria-label={`Remove colour ${position + 1}`} disabled={palette.colors.length <= minPaletteColors}
            onClick={() => edit(index, { colors: palette.colors.filter((_, at) => at !== position) })}><Trash2 size={14} /></Button>
        </div>)}
      </div>
      <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
        <Button variant="secondary" size="sm" type="button" disabled={palette.colors.length >= maxPaletteColors}
          onClick={() => edit(index, { colors: [...palette.colors, ''] })}><Plus size={14} />Add color</Button>
        <Button variant="ghost" size="sm" type="button" onClick={() => setPalettes(current => current.filter((_, position) => position !== index))}>
          Delete {palette.name || `palette ${index + 1}`}
        </Button>
      </div>
    </div>)}
    {palettes.length < maxBrandPalettes && <div><Button variant="secondary" type="button"
      onClick={() => setPalettes(current => [...current, { name: '', program: '', colors: ['', '', ''] }])}>
      <Plus size={14} />Add palette
    </Button></div>}
  </BrandPanel>
}


export function WritingEditor({ tenant, initial, onClose, onSave }: {
  tenant: string
  initial: BrandWriting
  onClose: () => void
  onSave: (writing: BrandWriting) => Promise<void>
}) {
  const [draft, setDraft] = useState(initial)
  const [proposal, setProposal] = useState<{ voice: string; examples: string } | null>(null)
  const [generating, setGenerating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const field = (key: 'voice' | 'text' | 'examples', label: string, rows: number, maxLength: number, hint: string) =>
    <div style={{ ...stack, gap: spacing.sm }}>
      <Textarea label={label} rows={rows} maxLength={maxLength} value={draft[key]} hint={hint}
        onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} />
      {key !== 'examples' && draft[key].trim() &&
        <div style={{ padding: spacing.md, border: `1px solid ${colors.border}`, borderRadius: radius.md, display: 'grid', gap: spacing.sm }}>
          <span style={{ ...typography.helper, color: colors.textMuted }}>Preview</span>
          <MarkdownBlocks blocks={excerptMarkdown(draft[key], 800).blocks} />
        </div>}
    </div>

  const generate = async () => {
    setGenerating(true); setError('')
    const form = new FormData()
    form.set('kind', 'voice')
    form.set('permission', 'true')
    form.set('text', (draft.text || draft.voice).trim())
    try {
      const result = await requestBrandSource<{ guidance: string; examples: string }>(tenant, 'analyze', form)
      setProposal({ voice: result.guidance, examples: result.examples })
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Guidance could not be generated.') }
    finally { setGenerating(false) }
  }

  const save = async () => {
    setSaving(true); setError('')
    try { await onSave(draft) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The writing guidelines could not be saved.') }
    finally { setSaving(false) }
  }

  return <BrandPanel title="Edit writing guidelines" onClose={onClose} onSave={() => void save()} saving={saving} dirty={dirty} error={error}>
    {field('voice', 'Voice and tone', 6, 10000, 'How your school sounds. Shown to families, and used to direct AI drafts.')}
    {field('text', 'Editorial guidelines', 12, 50000, 'Wording, terminology and formatting rules. Headings, lists and emphasis are formatted automatically.')}
    {field('examples', 'Writing examples', 6, 10000, 'One example per line. Write “Instead of | We say” to show a preferred replacement.')}
    <div style={{ ...stack, gap: spacing.sm }}>
      <div><LoadingButton loading={generating} loadingLabel="Reading source…" variant="secondary"
        disabled={generating || saving || !(draft.text.trim() || draft.voice.trim())} onClick={() => void generate()}>
        {generating ? 'Reading source…' : 'Generate writing guidelines'}
      </LoadingButton></div>
      <span style={{ ...typography.helper, color: colors.textMuted }}>Uses your editorial guidelines as source material. Nothing changes until you use the suggestion and save.</span>
    </div>
    {proposal && <div style={{ ...stack, gap: spacing.md, padding: spacing.lg, border: `1px solid ${colors.border}`, borderRadius: radius.md }}>
      <span style={{ ...typography.label, color: colors.text }}>Suggested writing guidelines</span>
      <div style={{ display: 'grid', gap: spacing.sm }}>
        <span style={{ ...typography.helper, color: colors.textMuted }}>Voice and tone</span>
        <Markdown text={proposal.voice} />
      </div>
      <div style={{ display: 'grid', gap: spacing.sm }}>
        <span style={{ ...typography.helper, color: colors.textMuted }}>Writing examples</span>
        <Markdown text={proposal.examples} />
      </div>
      <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
        <Button size="sm" onClick={() => { setDraft(current => ({ ...current, voice: proposal.voice, examples: proposal.examples })); setProposal(null) }}>
          Use these suggestions
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setProposal(null)}>Discard</Button>
      </div>
    </div>}
  </BrandPanel>
}


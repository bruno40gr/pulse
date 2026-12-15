'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Disclosure } from '@/components/ui/Disclosure'
import BrandWebsiteImport from '@/components/settings/BrandWebsiteImport'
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
import { brandColorFields, brandColorPattern, brandFontStack, brandFonts, brandPaletteRoleKeys, brandTypeFaces, brandTypeRoleKeys, brandTypeWeights, maxBrandPalettes, maxPaletteColors, maxTypeLeading, maxTypeTracking, minPaletteColors, minTypeLeading, minTypeTracking, requestBrandSource, type BrandDesign, type BrandPalette, type BrandPaletteRole, type BrandPaletteRoleKey, type BrandTypeFace, type BrandTypeRole, type BrandTypeRoleKey, type BrandTypography } from '@/lib/brand-portal'
import { brandColors, paletteRoleLabel, typeRoleLabel, typeRoleSample, type BrandWriting } from '@/lib/brand-book'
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

export function ColorsEditor({ tenant, initial, onClose, onSave }: {
  tenant: string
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
    <div style={{ padding: `${spacing.md} 0` }}>
      <BrandWebsiteImport tenant={tenant} website={design.website} onApply={(identity: { url: string; colors: string[]; heading?: string; body?: string }) => setDesign(current => ({
        ...current,
        website: identity.url,
        ...(identity.colors[0] ? { primaryColor: identity.colors[0].toUpperCase() } : {}),
        ...(identity.colors[1] ? { secondaryColor: identity.colors[1].toUpperCase() } : {}),
        ...(identity.colors[2] ? { accentColor: identity.colors[2].toUpperCase() } : {}),
        ...(identity.colors.length > 3 ? { extraColors: identity.colors.slice(3).map((hex, index) => ({ name: `Color ${index + 4}`, hex: hex.toUpperCase() })) } : {}),
        ...(identity.heading ? { headingFont: identity.heading, typography: { ...current.typography, faces: { ...current.typography.faces, expressive: identity.heading } } } : {}),
        ...(identity.body ? { bodyFont: identity.body, typography: { ...current.typography, faces: { ...current.typography.faces, body: identity.body } } } : {}),
      }))} />
    </div>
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
  const [googleLink, setGoogleLink] = useState('')
  const [adobeLink, setAdobeLink] = useState('')
  const fontLinks = design.fontLinks ?? []
  useEffect(() => {
    const nodes = fontLinks.map(link => {
      const element = document.createElement('link')
      element.rel = 'stylesheet'
      element.href = link.url
      document.head.appendChild(element)
      return element
    })
    return () => nodes.forEach(node => node.remove())
  }, [JSON.stringify(fontLinks)])
  const addLink = (kind: 'google' | 'adobe') => {
    const url = (kind === 'google' ? googleLink : adobeLink).trim()
    if (!/^https:\/\//.test(url)) return
    const match = kind === 'google' ? url.match(/[?&]family=([^&:]+)/) : null
    const family = match ? decodeURIComponent(match[1]).replace(/\+/g, ' ') : ''
    setDesign(current => ({ ...current, fontLinks: [...(current.fontLinks ?? []), { kind, url, family }] }))
    if (kind === 'google') setGoogleLink(''); else setAdobeLink('')
  }
  const dirty = JSON.stringify(design) !== JSON.stringify(initial)
  const typeSettings: BrandTypography = design.typography ?? { kerning: '', faces: { expressive: '', serious: '', body: '' }, roles: [] }
  const faces = typeSettings.faces
  const setTypography = (patch: Partial<BrandTypography>) => setDesign(current => ({ ...current, typography: { ...typeSettings, ...patch } }))

  // Any family the school uses can be typed; the list is a shortcut, not a limit.
  const fontChoice = (key: BrandTypeFace, label: string, hint: string) =>
    <Input label={label} list="brand-font-options" value={faces[key]} hint={hint} style={{ fontFamily: font(faces[key]) }}
      onChange={event => setTypography({ faces: { ...faces, [key]: event.target.value } })} />

  const defaultRole = (key: BrandTypeRoleKey): BrandTypeRole => ({
    key, face: key === 'body' || key === 'caption' || key === 'eyebrow' ? 'body' : 'expressive',
    weight: 700, tracking: 0, leading: key === 'body' ? 1.5 : 1.1, transform: 'none', purpose: '',
  })
  const updateRole = (key: BrandTypeRoleKey, patch: Partial<BrandTypeRole>) => setTypography({
    roles: typeSettings.roles.some(role => role.key === key)
      ? typeSettings.roles.map(role => role.key === key ? { ...role, ...patch } : role)
      : [...typeSettings.roles, { ...defaultRole(key), ...patch }],
  })
  const addRole = (key: BrandTypeRoleKey) => setTypography({ roles: [...typeSettings.roles, {
    key, face: key === 'body' || key === 'eyebrow' || key === 'caption' ? 'body' : 'expressive',
    weight: 700, tracking: 0, leading: 1, transform: key === 'eyebrow' ? 'uppercase' : 'none', purpose: '',
  }] })
  const removeRole = (key: BrandTypeRoleKey) => setTypography({ roles: typeSettings.roles.filter(role => role.key !== key) })

  const roleEditor = (key: BrandTypeRoleKey, open = false) => {
    // Display and Body are editable straight away; the rest start when opened.
    const role = typeSettings.roles.find(item => item.key === key) ?? defaultRole(key)
    const label = typeRoleLabel(key)
    const faceName = faces[role.face] || (role.face === 'body' ? faces.body : faces.expressive)
    return <Disclosure key={key} summary={<span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
      <span>{label} · {faceName || 'Default font'} · {role.weight}</span>
      <span aria-hidden="true" style={{
        fontFamily: font(faceName), fontWeight: role.weight, letterSpacing: `${role.tracking}em`, lineHeight: role.leading,
        textTransform: role.transform === 'uppercase' ? 'uppercase' : 'none', fontSize: typography.sizeBase, overflowWrap: 'anywhere',
      }}>{typeRoleSample(key)}</span>
    </span>}>
      <div style={{ ...stack, gap: spacing.md, padding: `${spacing.md} 0` }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: spacing.md }}>
          <Select label="Face" value={role.face} onChange={event => updateRole(key, { face: event.target.value as BrandTypeFace })}>
            {brandTypeFaces.map(option => <option key={option} value={option}>{option === 'expressive' ? 'Expressive display' : option === 'serious' ? 'Serious display' : 'Body'}</option>)}
          </Select>
          <Select label="Weight" value={String(role.weight)} onChange={event => updateRole(key, { weight: Number(event.target.value) })}>
            {brandTypeWeights.map(weight => <option key={weight} value={weight}>{weight}</option>)}
          </Select>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 120px), 1fr))', gap: spacing.md }}>
          <Input label="Tracking (em)" type="number" step={0.005} min={minTypeTracking} max={maxTypeTracking}
            value={String(role.tracking)} onChange={event => updateRole(key, { tracking: Number(event.target.value) })} />
          <Input label="Leading" type="number" step={0.05} min={minTypeLeading} max={maxTypeLeading}
            value={String(role.leading)} onChange={event => updateRole(key, { leading: Number(event.target.value) })} />
          <Select label="Capitalisation" value={role.transform || 'none'} onChange={event => updateRole(key, { transform: event.target.value as BrandTypeRole['transform'] })}>
            <option value="none">As written</option>
            <option value="uppercase">Uppercase</option>
          </Select>
        </div>
        <Input label="Where it is used" maxLength={200} value={role.purpose} onChange={event => updateRole(key, { purpose: event.target.value })} />
        <div><Button variant="ghost" size="sm" type="button" onClick={() => removeRole(key)}>Remove {label.toLowerCase()} role</Button></div>
      </div>
    </Disclosure>
  }

  const save = async () => {
    const invalid = typeSettings.roles.find(role => role.tracking < minTypeTracking || role.tracking > maxTypeTracking ||
      role.leading < minTypeLeading || role.leading > maxTypeLeading || !Number.isFinite(role.tracking) || !Number.isFinite(role.leading))
    if (invalid) { setError(`Check the tracking and leading for ${typeRoleLabel(invalid.key)}.`); return }
    setSaving(true); setError('')
    try { await onSave(design) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The typography could not be saved.') }
    finally { setSaving(false) }
  }

  return <BrandPanel title="Edit typography" onClose={onClose} onSave={() => void save()} saving={saving} dirty={dirty} error={error}>
    <datalist id="brand-font-options">{[...brandFonts, ...fontLinks.map(link => link.family).filter(Boolean)].map(name => <option key={name} value={name} />)}</datalist>
    {fontChoice('expressive', 'Display font', 'Headlines and large type.')}
    {fontChoice('serious', 'Alternate display font', 'An optional second face for other programs.')}
    {fontChoice('body', 'Body font', 'Body copy and labels.')}
    <Select label="Kerning" value={typeSettings.kerning} onChange={event => setTypography({ kerning: event.target.value as BrandTypography['kerning'] })}>
      <option value="">Default</option>
      <option value="normal">Normal</option>
      <option value="none">None</option>
    </Select>
    <div style={{ ...stack, gap: spacing.sm }}>
      <span style={{ ...typography.label, color: colors.text }}>Add a font</span>
      <Input label="Google Fonts link" value={googleLink} placeholder="https://fonts.googleapis.com/css2?family=Asap&display=swap" onChange={event => setGoogleLink(event.target.value)} />
      <div><Button variant="secondary" size="sm" type="button" onClick={() => addLink('google')}>Add Google font</Button></div>
      <Input label="Adobe Fonts kit link" value={adobeLink} placeholder="https://use.typekit.net/your-kit.css" onChange={event => setAdobeLink(event.target.value)} />
      <div><Button variant="secondary" size="sm" type="button" onClick={() => addLink('adobe')}>Add Adobe font</Button></div>
      {fontLinks.map((link, index) => <div key={index} style={{ display: 'flex', gap: spacing.sm, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span style={{ ...typography.helper, color: colors.text }}>{link.family || link.kind}</span>
        <span style={{ ...typography.helper, color: colors.textMuted, overflowWrap: 'anywhere' }}>{link.url}</span>
        <Button variant="ghost" size="sm" type="button" onClick={() => setDesign(current => ({ ...current, fontLinks: (current.fontLinks ?? []).filter((_, at) => at !== index) }))}>Remove</Button>
      </div>)}
    </div>
    <div style={{ ...stack, gap: spacing.sm }}>
      <span style={{ ...typography.label, color: colors.text }}>Type roles</span>
      {roleEditor('display', true)}
      {roleEditor('body', true)}
      <Disclosure summary="Advanced roles">
        <div style={{ display: 'grid', gap: spacing.sm, padding: `${spacing.sm} 0` }}>
          {roleEditor('heading')}
          {roleEditor('subheading')}
          {roleEditor('eyebrow')}
          {roleEditor('caption')}
        </div>
      </Disclosure>
    </div>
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
      hint="Layout, typography treatment, photography and color rules Studio should follow. Headings, lists and emphasis are formatted automatically."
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
  const setRoles = (index: number, roles: BrandPaletteRole[]) => edit(index, { roles, colors: roles.map(role => role.color) })
  const editRole = (index: number, position: number, patch: Partial<BrandPaletteRole>) => {
    const roles = palettes[index].roles ?? []
    setRoles(index, roles.map((role, at) => at === position ? { ...role, ...patch } : role))
  }
  const moveRole = (index: number, position: number, offset: number) => {
    const roles = [...(palettes[index].roles ?? [])]
    const target = position + offset
    if (target < 0 || target >= roles.length) return
    ;[roles[position], roles[target]] = [roles[target], roles[position]]
    setRoles(index, roles)
  }
  const addRole = (index: number) => {
    const roles = palettes[index].roles ?? []
    const key = brandPaletteRoleKeys.find(candidate => !roles.some(role => role.key === candidate))
    if (!key) return
    setRoles(index, [...roles, { key, color: saved[0]?.hex ?? '', pct: 0, application: '' }])
  }
  const removeRole = (index: number, position: number) =>
    setRoles(index, (palettes[index].roles ?? []).filter((_, at) => at !== position))
  const convert = (index: number) => {
    const colors = palettes[index].colors
    const keys = brandPaletteRoleKeys.slice(0, Math.min(maxPaletteColors, Math.max(minPaletteColors, colors.length)))
    setRoles(index, keys.map((key, position) => ({ key, color: colors[position] ?? '', pct: 0, application: '' })))
  }

  const save = async () => {
    for (const [index, palette] of palettes.entries()) {
      const label = palette.name || `palette ${index + 1}`
      if (!palette.name.trim()) { setError(`Give ${label} a name.`); return }
      if (palette.roles) {
        const roles = palette.roles
        if (roles.length < minPaletteColors || roles.length > maxPaletteColors) {
          setError(`Use between ${minPaletteColors} and ${maxPaletteColors} color roles in ${label}.`); return
        }
        if (new Set(roles.map(role => role.key)).size !== roles.length) { setError(`Choose each color role once in ${label}.`); return }
        if (roles.some(role => !brandColorPattern.test(role.color))) { setError(`Every color in ${label} needs a six-digit HEX value.`); return }
        if (roles.some(role => !Number.isInteger(role.pct) || role.pct < 0 || role.pct > 100)) {
          setError(`Use whole percentages from 0 to 100 in ${label}.`); return
        }
        const total = roles.reduce((sum, role) => sum + role.pct, 0)
        if (roles.some(role => role.pct > 0) && total !== 100) {
          setError(`Color role percentages in ${label} must add up to 100%.`); return
        }
      } else {
        if (palette.colors.length < minPaletteColors || palette.colors.length > maxPaletteColors) {
          setError(`Use between ${minPaletteColors} and ${maxPaletteColors} colors in ${label}.`); return
        }
        if (palette.colors.some(color => !brandColorPattern.test(color))) {
          setError(`Every color in ${label} needs a six-digit HEX value.`); return
        }
      }
    }
    setSaving(true); setError('')
    try { await onSave({ ...initial, palettes }) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The palettes could not be saved.') }
    finally { setSaving(false) }
  }

  const paletteStrip = (palette: BrandPalette) => palette.roles?.length
    ? palette.roles.map(role => ({ hex: role.color, share: role.pct || 1 }))
    : palette.colors.map(hex => ({ hex, share: 1 }))

  const colorOptions = (value: string) => <>
    <option value="">Custom HEX</option>
    {saved.map(color => <option key={color.key} value={color.hex}>{color.name} · {color.hex}</option>)}
    {value && !saved.some(color => color.hex === value) && <option value={value}>Custom · {value}</option>}
  </>

  return <BrandPanel title="Edit color palettes" onClose={onClose} onSave={() => void save()} saving={saving} dirty={dirty} error={error}>
    {palettes.map((palette, index) => {
      const roles = palette.roles ?? []
      const total = roles.reduce((sum, role) => sum + role.pct, 0)
      return <div key={index} style={{ ...stack, gap: spacing.md, padding: spacing.lg, border: `1px solid ${colors.border}`, borderRadius: radius.md }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: spacing.md }}>
          <Input label="Palette name" maxLength={40} value={palette.name} onChange={event => edit(index, { name: event.target.value })} />
          <Input label="Program or category" maxLength={40} value={palette.program} onChange={event => edit(index, { program: event.target.value })} />
        </div>
        <div style={{ display: 'flex', height: 40, overflow: 'hidden', borderRadius: radius.sm, border: `1px solid ${colors.border}` }}>
          {paletteStrip(palette).map((part, position) => <span key={position} style={{ flex: `${part.share} 1 0`, minWidth: 0, background: brandColorPattern.test(part.hex) ? part.hex : colors.surfaceMuted }} />)}
        </div>
        {roles.length ? <div style={{ ...stack, gap: spacing.md }}>
          {roles.map((role, position) => <div key={position} style={{ ...stack, gap: spacing.sm, paddingBottom: spacing.sm, borderBottom: `1px solid ${colors.borderLight}` }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 130px), 1fr))', gap: spacing.sm }}>
              <Select label="Color role" value={role.key} onChange={event => editRole(index, position, { key: event.target.value as BrandPaletteRoleKey })}>
                {brandPaletteRoleKeys.map(key => <option key={key} value={key}>{paletteRoleLabel(key)}</option>)}
              </Select>
              <Select label="Brand color" value={saved.some(color => color.hex === role.color) ? role.color : ''}
                onChange={event => { if (event.target.value) editRole(index, position, { color: event.target.value }) }}>
                {colorOptions(role.color)}
              </Select>
              <Input label="HEX" maxLength={7} value={role.color} onChange={event => editRole(index, position, { color: event.target.value.toUpperCase() })} />
              <Input label="Share %" type="number" min={0} max={100} step={1} value={String(role.pct)}
                onChange={event => editRole(index, position, { pct: Number(event.target.value) })} />
            </div>
            <Input label="How to apply it" maxLength={120} value={role.application}
              onChange={event => editRole(index, position, { application: event.target.value })} />
            <div style={{ display: 'flex', gap: spacing.sm }}>
              <Button variant="ghost" size="sm" type="button" aria-label={`Move ${paletteRoleLabel(role.key)} up`} disabled={position === 0} onClick={() => moveRole(index, position, -1)}><ArrowUp size={14} /></Button>
              <Button variant="ghost" size="sm" type="button" aria-label={`Move ${paletteRoleLabel(role.key)} down`} disabled={position === roles.length - 1} onClick={() => moveRole(index, position, 1)}><ArrowDown size={14} /></Button>
              <Button variant="ghost" size="sm" type="button" aria-label={`Remove ${paletteRoleLabel(role.key)}`} disabled={roles.length <= minPaletteColors} onClick={() => removeRole(index, position)}><Trash2 size={14} /></Button>
            </div>
          </div>)}
          <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' }}>
            <Button variant="secondary" size="sm" type="button" disabled={roles.length >= maxPaletteColors} onClick={() => addRole(index)}><Plus size={14} />Add color role</Button>
            <Button variant="ghost" size="sm" type="button" onClick={() => edit(index, { roles: undefined, colors: roles.map(role => role.color) })}>Remove color roles</Button>
            <span role="status" style={{ ...typography.helper, color: roles.some(role => role.pct > 0) && total !== 100 ? colors.error : colors.textMuted }}>
              Shares total {total}%
            </span>
          </div>
        </div> : <div style={{ ...stack, gap: spacing.sm }}>
          {palette.colors.map((hex, position) => <div key={position} style={{ display: 'flex', gap: spacing.md, alignItems: 'center' }}>
            <input aria-label={`Color ${position + 1}`} type="color" value={brandColorPattern.test(hex) ? hex : '#000000'}
              onChange={event => edit(index, { colors: palette.colors.map((item, at) => at === position ? event.target.value.toUpperCase() : item) })}
              style={{ width: 52, height: 44, padding: 2, border: `1px solid ${colors.border}`, borderRadius: radius.sm, background: colors.surface, cursor: 'pointer' }} />
            <Button variant="ghost" size="sm" type="button" aria-label={`Remove color ${position + 1}`} disabled={palette.colors.length <= minPaletteColors}
              onClick={() => edit(index, { colors: palette.colors.filter((_, at) => at !== position) })}><Trash2 size={14} /></Button>
          </div>)}
          <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
            <Button variant="secondary" size="sm" type="button" disabled={palette.colors.length >= maxPaletteColors}
              onClick={() => edit(index, { colors: [...palette.colors, ''] })}><Plus size={14} />Add color</Button>
            <Button variant="ghost" size="sm" type="button" onClick={() => convert(index)}>Add color roles</Button>
          </div>
        </div>}
        <div>
          <Button variant="ghost" size="sm" type="button" onClick={() => setPalettes(current => current.filter((_, position) => position !== index))}>
            Delete {palette.name || `palette ${index + 1}`}
          </Button>
        </div>
      </div>
    })}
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


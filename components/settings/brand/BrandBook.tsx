'use client'

import { useEffect, useRef, useState } from 'react'
import { FileText, Frame, Images, LayoutTemplate, PenLine, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { EmptyState } from '@/components/ui/EmptyState'
import { MarkdownBlocks } from '@/components/ui/Markdown'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { excerptMarkdown } from '@/lib/markdown'
import { namedPalettes, paletteStrip, paletteRoleLabel, sourceRows, typeRoleLabel, typeRoleSample, visibleBrandColors, writingExamples } from '@/lib/brand-book'
import { brandFontStack, brandPortalUrl, brandTypographyFaces, type BrandDesign, type BrandReference } from '@/lib/brand-portal'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { colors, radius, spacing, typography } from '@/lib/tokens'

export type BrandBookSection = 'logos' | 'colors' | 'palettes' | 'typography' | 'visual' | 'writing' | 'source' | 'references'
export type BrandBookData = {
  logos: { light: string; dark: string }
  design: BrandDesign
  writing: { voice: string; text: string; source: string; examples: string }
  references: BrandReference[]
}

const editAction = (onClick: () => void) => <Button variant="ghost" size="sm" onClick={onClick}>Edit</Button>
const font = (name: string) => brandFontStack(name || '', typography.fontSans)

function LogosPanel({ light, dark }: { light: string; dark: string }) {
  const tile = (url: string, label: string, background: string, foreground: string) => <div style={{
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    minHeight: 132, padding: spacing['2xl'], borderRadius: radius.lg, background, border: `1px solid ${colors.border}`,
  }}>
    {url
      // The saved brand asset, never a reconstruction.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={url} alt={`${label} logo`} style={{ display: 'block', maxWidth: '100%', maxHeight: 72, objectFit: 'contain' }} />
      : <span style={{ ...typography.label, color: foreground }}>Not added</span>}
  </div>
  const figure = (url: string, label: string, background: string, foreground: string) => <figure style={{ margin: 0, display: 'grid', gap: spacing.sm }}>
    {tile(url, label, background, foreground)}
    <figcaption style={{ ...typography.helper, color: colors.textMuted }}>{label}</figcaption>
  </figure>
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: spacing.lg }}>
    {figure(light, 'Light background', colors.surface, colors.textMuted)}
    {figure(dark, 'Dark background', colors.espresso, 'rgba(255,255,255,0.72)')}
  </div>
}

export function BrandColorsPanel({ design, onEdit }: { design: BrandDesign; onEdit: () => void }) {
  const entries = visibleBrandColors(design)
  const [copied, setCopied] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const copy = async (hex: string) => {
    try { await navigator.clipboard.writeText(hex) } catch { return }
    setCopied(hex)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(''), 1600)
  }
  return <DenseSectionPanel title="Brand colors" headingLevel="h2" actions={entries.length ? editAction(onEdit) : undefined}>
    {entries.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))', gap: spacing.lg }}>
      {entries.map(color => <div key={color.key} style={{ display: 'grid', gap: spacing.sm, minWidth: 0 }}>
        <div role="img" aria-label={`${color.name} ${color.hex}`} style={{
          width: '100%', aspectRatio: '1 / 1', borderRadius: radius.md,
          background: color.hex, border: `1px solid ${colors.border}`,
        }} />
        <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <span style={{ ...typography.label, color: colors.text, overflowWrap: 'anywhere' }}>{color.name}</span>
          <button type="button" onClick={() => void copy(color.hex)} aria-label={`Copy ${color.name} ${color.hex}`}
            style={{ justifySelf: 'start', border: 0, padding: 0, background: 'none', cursor: 'copy', fontFamily: typography.fontMono, fontSize: typography.sizeSm, color: copied === color.hex ? colors.success : colors.textMuted }}>
            {copied === color.hex ? 'Copied' : color.hex}
          </button>
        </div>
      </div>)}
    </div> : <EmptyState icon={<Images />} title="No brand colors yet"
      description="Add the colors your school uses so every flyer, email and post starts on brand."
      action={<Button variant="secondary" onClick={onEdit}>Add color</Button>} />}
  </DenseSectionPanel>
}

export function BrandPalettesPanel({ design, onEdit }: { design: BrandDesign; onEdit: () => void }) {
  const palettes = namedPalettes(design)
  return <DenseSectionPanel title="Color palettes" headingLevel="h2" actions={palettes.length ? editAction(onEdit) : undefined}>
    {palettes.length ? <div style={{ display: 'grid', gap: spacing.xl }}>
      {palettes.map((palette, index) => {
        const label = palette.name || `Palette ${index + 1}`
        const roles = palette.roles ?? []
        const strip = paletteStrip(palette)
        const total = roles.reduce((sum, role) => sum + role.pct, 0)
        return <div key={`${palette.name}:${index}`} style={{ display: 'grid', gap: spacing.sm }}>
          <div style={{ display: 'flex', gap: spacing.sm, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <span style={{ ...typography.label, color: colors.text }}>{label}</span>
            {palette.program && <span style={{ ...typography.helper, color: colors.textMuted }}>{palette.program}</span>}
          </div>
          {strip.length > 0 && <div aria-label={`${label} colors`} style={{
            display: 'flex', height: 56, overflow: 'hidden', borderRadius: radius.md, border: `1px solid ${colors.border}`,
          }}>{strip.map((part, position) => <span key={`${part.hex}:${position}`} title={roles[position] ? `${paletteRoleLabel(roles[position].key)} · ${roles[position].pct}%` : undefined}
            style={{ flex: `${part.share} 1 0`, minWidth: 0, background: part.hex }} />)}</div>}
          {roles.length > 0 && <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 2 }}>
            {roles.map(role => <li key={role.key} style={{ ...typography.helper, color: colors.textSecondary, display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
              <span style={{ color: colors.text, fontWeight: typography.weightSemibold }}>{paletteRoleLabel(role.key)}</span>
              <span>{role.pct}%</span>
              {role.application && <span>{role.application}</span>}
            </li>)}
          </ul>}
          {roles.length > 0 && total > 0 && total !== 100 && <span role="status" style={{ ...typography.helper, color: colors.warning }}>
            Shares total {total}%, not 100%.
          </span>}
        </div>
      })}
    </div> : <EmptyState icon={<Frame />} title="No color palettes yet"
      description="Create palettes for different programs and campaigns."
      action={<Button variant="secondary" onClick={onEdit}>Add palette</Button>} />}
  </DenseSectionPanel>
}

export function BrandTypographyPanel({ design, onEdit }: { design: BrandDesign; onEdit: () => void }) {
  const faces = brandTypographyFaces(design)
  const roles = design.typography?.roles ?? []
  const kerning = design.typography?.kerning
  if (!faces.expressive && !faces.serious && !faces.body && !roles.length) return <DenseSectionPanel title="Typography" headingLevel="h2">
    <EmptyState icon={<PenLine />} title="No typography yet" description="Choose the fonts used in your creative materials."
      action={<Button variant="secondary" onClick={onEdit}>Set typography</Button>} />
  </DenseSectionPanel>
  const specimen = (label: string, name: string, key: 'display' | 'body') => <div style={{ display: 'grid', gap: spacing.sm }}>
    <span style={{ ...typography.helper, color: colors.textMuted }}>{label} · {name || 'Default font'}</span>
    <div style={{ fontFamily: font(name), fontSize: key === 'display' ? typography.size3xl : typography.sizeMd,
      fontWeight: key === 'display' ? typography.weightBold : typography.weightNormal,
      lineHeight: key === 'display' ? 1.05 : 1.65, letterSpacing: key === 'display' ? '-0.01em' : undefined,
      color: colors.text, maxWidth: key === 'body' ? 460 : undefined }}>
      {key === 'display' ? 'JOIN THE BAND' : 'Make music, meet new friends and discover what you’re capable of.'}
    </div>
  </div>
  return <DenseSectionPanel title="Typography" headingLevel="h2" actions={editAction(onEdit)}>
    <div style={{ display: 'grid', gap: spacing.xl }}>
      {faces.expressive && specimen('Expressive display', faces.expressive, 'display')}
      {faces.serious && specimen('Serious display', faces.serious, 'display')}
      {faces.body && specimen('Body', faces.body, 'body')}
      {roles.length > 0 && <div style={{ display: 'grid', gap: spacing.md }}>
        {roles.map(role => <div key={role.key} style={{ display: 'grid', gap: 2 }}>
          <span style={{ ...typography.helper, color: colors.textMuted }}>
            {typeRoleLabel(role.key)}{role.purpose ? ` · ${role.purpose}` : ''}
          </span>
          <span style={{
            fontFamily: font(faces[role.face] || (role.face === 'body' ? faces.body : faces.expressive)),
            fontWeight: role.weight, lineHeight: role.leading, letterSpacing: `${role.tracking}em`,
            textTransform: role.transform === 'uppercase' ? 'uppercase' : 'none',
            fontSize: role.key === 'body' ? typography.sizeMd : role.key === 'caption' ? typography.sizeBase : typography.sizeLg,
            color: colors.text, overflowWrap: 'anywhere',
          }}>{typeRoleSample(role.key)}</span>
        </div>)}
      </div>}
      {kerning && <span style={{ ...typography.helper, color: colors.textMuted }}>Kerning · {kerning === 'none' ? 'None' : 'Normal'}</span>}
    </div>
  </DenseSectionPanel>
}


export function VisualGuidelinesPanel({ design, onEdit }: { design: BrandDesign; onEdit: () => void }) {
  const rules = (design.layoutRules ?? '').trim()
  const { blocks, truncated } = excerptMarkdown(rules, 620)
  return <DenseSectionPanel title="Visual guidelines" headingLevel="h2" actions={rules ? editAction(onEdit) : undefined}>
    {rules ? <div style={{ display: 'grid', gap: spacing.md }}>
      <MarkdownBlocks blocks={blocks} />
      {truncated && <div><Button variant="ghost" size="sm" onClick={onEdit}>View full guidelines</Button></div>}
    </div> : <EmptyState icon={<LayoutTemplate />} title="No visual guidelines yet"
      description="Describe how your artwork should look so Studio follows your direction."
      action={<Button variant="secondary" onClick={onEdit}>Add guidelines</Button>} />}
  </DenseSectionPanel>
}

function ProsePanel({ title, text, emptyTitle, emptyDescription, addLabel, onEdit }: {
  title: string; text: string; emptyTitle: string; emptyDescription: string; addLabel: string; onEdit: () => void
}) {
  const content = text.trim()
  const parsed = excerptMarkdown(content, 700)
  // A saved guide often repeats its own title; the panel title already says it.
  const blocks = parsed.blocks.filter((block, index) => !(index === 0 && block.type === 'heading' &&
    block.inline.map(node => node.text).join('').trim().toLowerCase() === title.toLowerCase()))
  return <DenseSectionPanel title={title} headingLevel="h3">
    {content ? <div style={{ display: 'grid', gap: spacing.md }}>
      <MarkdownBlocks blocks={blocks} />
      {parsed.truncated && <div><Button variant="ghost" size="sm" onClick={onEdit}>View full guidelines</Button></div>}
    </div> : <EmptyState variant="embedded" density="compact" icon={<FileText />} title={emptyTitle}
      description={emptyDescription} action={<Button variant="secondary" onClick={onEdit}>{addLabel}</Button>} />}
  </DenseSectionPanel>
}

function WritingExamplesPanel({ examples, onEdit }: { examples: string; onEdit: () => void }) {
  const { comparisons, examples: lines } = writingExamples(examples)
  const empty = !comparisons.length && !lines.length
  return <DenseSectionPanel title="Writing examples" headingLevel="h3">
    {empty ? <EmptyState variant="embedded" density="compact" icon={<PenLine />} title="No writing examples yet"
      description="Add lines that sound like your school so AI drafts start from approved wording."
      action={<Button variant="secondary" onClick={onEdit}>Add examples</Button>} /> : <div style={{ display: 'grid', gap: spacing.lg }}>
      {comparisons.length > 0 && <div role="table" aria-label="Preferred wording" style={{ display: 'grid', gap: 0, border: `1px solid ${colors.border}`, borderRadius: radius.md, overflow: 'hidden' }}>
        <div role="row" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', background: colors.surfaceMuted }}>
          <span role="columnheader" style={{ ...typography.helper, color: colors.textMuted, padding: `${spacing.sm} ${spacing.md}` }}>Instead of</span>
          <span role="columnheader" style={{ ...typography.helper, color: colors.text, padding: `${spacing.sm} ${spacing.md}` }}>We say</span>
        </div>
        {comparisons.map((row, index) => <div role="row" key={index} style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', borderTop: `1px solid ${colors.borderLight}` }}>
          <span role="cell" style={{ ...typography.bodySmall, color: colors.textMuted, padding: `${spacing.sm} ${spacing.md}`, textDecoration: 'line-through' }}>{row.instead}</span>
          <span role="cell" style={{ ...typography.bodySmall, color: colors.text, padding: `${spacing.sm} ${spacing.md}` }}>{row.say}</span>
        </div>)}
      </div>}
      {lines.length > 0 && <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: spacing.sm }}>
        {lines.map((line, index) => <li key={index} style={{
          ...typography.body, color: colors.text, lineHeight: 1.6,
          paddingLeft: spacing.md, borderLeft: `2px solid ${colors.borderLight}`,
        }}>{line}</li>)}
      </ul>}
    </div>}
  </DenseSectionPanel>
}


export function SourceDocumentsPanel({ writing, design, onAdd }: {
  writing: BrandBookData['writing']; design: BrandDesign; onAdd: () => void
}) {
  const rows = sourceRows(writing, design)
  return <DenseSectionPanel title="Source documents" headingLevel="h3"
    actions={rows.length ? <Button variant="secondary" size="sm" onClick={onAdd}><Plus size={14} />Add source</Button> : undefined}>
    {rows.length ? <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: spacing.md }}>
      {rows.map(row => <li key={row.id} style={{ display: 'flex', gap: spacing.md, alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', borderTop: `1px solid ${colors.borderLight}`, paddingTop: spacing.md }}>
        <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <span style={{ ...typography.body, color: colors.text, fontWeight: typography.weightSemibold, overflowWrap: 'anywhere' }}>{row.name}</span>
          <span style={{ ...typography.helper, color: colors.textMuted, overflowWrap: 'anywhere' }}>{row.detail ? `${row.kind} · ${row.detail}` : row.kind}</span>
        </div>
        {row.href && <a href={row.href} target="_blank" rel="noreferrer" style={{ ...typography.bodySmall, color: colors.link }}>View</a>}
      </li>)}
    </ul> : <EmptyState variant="embedded" density="compact" icon={<FileText />} title="No source documents yet"
      description="Import the guide your guidelines should follow, so future edits start from the same material."
      action={<Button variant="secondary" onClick={onAdd}>Add source</Button>} />}
  </DenseSectionPanel>
}

export function ReferencesPanel({ tenant, references, onEdit }: { tenant: string; references: BrandReference[]; onEdit: () => void }) {
  return <DenseSectionPanel title="Reference designs" headingLevel="h2"
    actions={references.length ? <Button variant="secondary" size="sm" onClick={onEdit}><Plus size={14} />Add design</Button> : undefined}>
    {references.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 160px), 1fr))', gap: spacing.lg }}>
      {references.map(reference => {
        const src = brandPortalUrl(tenant, { id: reference.id, revision: reference.revision })
        return <div key={reference.id} style={{ display: 'grid', gap: spacing.sm }}>
          <a href={src} target="_blank" rel="noreferrer" aria-label={`Open ${reference.title}`}
            style={{ display: 'block', background: colors.surfaceMuted, borderRadius: radius.md, overflow: 'hidden' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={reference.title} loading="lazy" style={{ display: 'block', width: '100%', height: 150, objectFit: 'contain' }} />
          </a>
          <div style={{ display: 'flex', gap: spacing.xs, flexWrap: 'wrap' }}>
            <Badge size="sm" variant={reference.retired ? 'inactive' : 'success'}>{reference.retired ? 'Retired' : 'Active'}</Badge>
          </div>
          <span style={{ ...typography.bodySmall, color: colors.text, overflowWrap: 'anywhere' }}>{reference.title}</span>
        </div>
      })}
    </div> : <EmptyState variant="embedded" density="compact" icon={<Images />} title="No reference designs yet"
      description="Add artwork that shows the look Studio should follow."
      action={<Button variant="secondary" onClick={onEdit}>Add design</Button>} />}
  </DenseSectionPanel>
}


/** The brand book: identity on the left, how the school writes on the right. */
export function BrandBook({ tenant, data, onEdit }: {
  tenant: string; data: BrandBookData; onEdit: (section: BrandBookSection) => void
}) {
  const stacked = useMediaQuery('(max-width: 1023px)')
  const column = { display: 'grid', gap: spacing.xl, minWidth: 0 } as const
  return <div style={{
    display: 'grid',
    gridTemplateColumns: stacked ? 'minmax(0, 1fr)' : 'minmax(0, 2fr) minmax(0, 3fr)',
    gap: stacked ? spacing.xl : spacing['3xl'],
    alignItems: 'start',
  }}>
    <div style={column}>
      <DenseSectionPanel title="Logos" headingLevel="h2" actions={editAction(() => onEdit('logos'))}>
        <LogosPanel light={data.logos.light} dark={data.logos.dark} />
      </DenseSectionPanel>
      <BrandColorsPanel design={data.design} onEdit={() => onEdit('colors')} />
      <BrandPalettesPanel design={data.design} onEdit={() => onEdit('palettes')} />
      <BrandTypographyPanel design={data.design} onEdit={() => onEdit('typography')} />
      <VisualGuidelinesPanel design={data.design} onEdit={() => onEdit('visual')} />
      <ReferencesPanel tenant={tenant} references={data.references} onEdit={() => onEdit('references')} />
    </div>
    <div style={column}>
      <section aria-labelledby="writing-guidelines" style={{ display: 'grid', gap: spacing.lg, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
          <div id="writing-guidelines"><SectionTitle as="h2" variant="card" style={{ marginBottom: 0 }}>Writing guidelines</SectionTitle></div>
          {(data.writing.voice.trim() || data.writing.text.trim() || data.writing.examples.trim()) && editAction(() => onEdit('writing'))}
        </div>
        <ProsePanel title="Voice and tone" text={data.writing.voice}
          emptyTitle="No voice and tone yet"
          emptyDescription="Describe how your school sounds so every draft is recognisably yours."
          addLabel="Add voice and tone" onEdit={() => onEdit('writing')} />
        <ProsePanel title="Editorial guidelines" text={data.writing.text}
          emptyTitle="No editorial guidelines yet"
          emptyDescription="Record the wording, terminology and formatting rules your writing should follow."
          addLabel="Add guidelines" onEdit={() => onEdit('writing')} />
        <WritingExamplesPanel examples={data.writing.examples} onEdit={() => onEdit('writing')} />
        <SourceDocumentsPanel writing={data.writing} design={data.design} onAdd={() => onEdit('source')} />
      </section>
    </div>
  </div>
}


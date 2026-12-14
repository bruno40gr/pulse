'use client'

import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Textarea } from '@/components/ui/Textarea'
import { ControlButton } from '@/components/ui/ControlButton'
import { RecipientChip } from '@/components/ui/RecipientChip'
import { Tabs } from '@/components/ui/Tabs'
import type { BrandContext } from '@/lib/brand-portal'
import { studioPaletteChoices, freedomOptions, maxRefinementPrompt, suggestionLabels, toggleSuggestion, type StudioRefinement, type Suggestion } from '@/lib/studio-refinement'
import { interaction, colors, spacing, radius, typography } from '@/lib/tokens'

const group = (label: string, children: ReactNode) => <div style={{ display: 'grid', gap: spacing.sm, minWidth: 0 }}>
  <span style={typography.label}>{label}</span>
  {children}
</div>
const wrap = { display: 'flex', flexWrap: 'wrap', gap: spacing.xs } as const

export function PalettePicker({ brand, selectedKey, onSelect }: {
  brand?: BrandContext
  selectedKey?: string
  onSelect: (key?: string) => void
}) {
  const palettes = studioPaletteChoices(brand)
  if (!palettes.length) return null
  return group('Color palettes', <div role="group" aria-label="Color palettes"
    style={{ display: 'grid', gap: spacing.md, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))' }}>
    {palettes.map(({ key, name, colors: hexes, program }) => {
      const selected = key === selectedKey
      return <ControlButton type="button" key={key} kind="name" aria-pressed={selected}
        aria-label={[name, program, ...hexes].filter(Boolean).join(', ')}
        style={{ flexDirection: 'column', alignItems: 'start', padding: spacing.xs, textAlign: 'left', minWidth: 0 }}
        onClick={() => onSelect(selected ? undefined : key)}>
        <span style={{ ...typography.bodySmall, overflowWrap: 'anywhere' }}>{name}</span>
        <span aria-hidden style={{ display: 'flex', width: '100%', maxWidth: `${hexes.length * 2.5}rem`,
          overflow: 'hidden', borderRadius: radius.sm, outlineOffset: 2,
          outline: selected ? `2px solid ${interaction.selectedText}` : undefined }}>
          {hexes.map((hex, i) => <span key={i} style={{ flex: 1, aspectRatio: '1', background: hex }} />)}
        </span>
      </ControlButton>
    })}
  </div>)
}

export function RefinementComposer({ value, onChange, brand }: {
  value: StudioRefinement
  onChange: (value: StudioRefinement) => void
  brand?: BrandContext
}) {
  const id = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const { active, notes, palette: paletteChoice, freedom } = value
  const paletteStrip = (hexes: string[]) => <span aria-hidden style={{ display: 'inline-flex', border: `1px solid ${colors.border}`, borderRadius: radius.sm, overflow: 'hidden' }}>
    {hexes.map((hex, i) => <span key={i} style={{ background: hex, width: spacing.lg, height: spacing.sm }} />)}
  </span>
  const change = (patch: Partial<StudioRefinement>) => onChange({ ...value, ...patch })
  const toggle = (label: Suggestion) => change({ active: toggleSuggestion(active, label) })
  useLayoutEffect(() => {
    const node = input.current
    if (!node) return
    const fit = () => {
      node.style.height = 'auto'
      node.style.height = `${node.scrollHeight}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [notes])
  return <>
    <div style={{ display: 'grid', gap: spacing.sm }}>
      <label htmlFor={id} style={{ ...typography.body, fontWeight: typography.weightSemibold }}>What would you like to change?</label>
      <div style={{ border: `1px solid ${colors.border}`, borderRadius: radius.lg, background: colors.surface, minWidth: 0 }}>
        <Textarea id={id} ref={input} rows={4} value={notes} maxLength={maxRefinementPrompt}
          style={{ border: 0, resize: 'none', maxHeight: '35dvh' }} placeholder="Describe the changes you'd like to see…"
          onChange={event => change({ notes: event.target.value })} />
        {(active.length > 0 || paletteChoice) && <div style={{ ...wrap, padding: spacing.sm }}>
          {active.map(label => <RecipientChip key={label} name={label} removeLabel={`Remove ${label}`} onRemove={() => toggle(label)} />)}
          {paletteChoice && <ControlButton type="button" kind="toggle" selected aria-label={`Remove colour palette ${paletteChoice.name}`} onClick={() => change({ palette: undefined })}>
            {paletteStrip(paletteChoice.colors)}
            {paletteChoice.name} ×
          </ControlButton>}
        </div>}
      </div>
    </div>
    {group('Suggestions', <div role="group" aria-label="Suggestions" style={{ ...wrap, display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', justifyItems: 'start' }}>
      {suggestionLabels.map(label => <ControlButton key={label} kind="toggle" selected={active.includes(label)} aria-pressed={active.includes(label)} onClick={() => toggle(label)}>{label}</ControlButton>)}
    </div>)}
    <PalettePicker brand={brand} selectedKey={paletteChoice?.key}
      onSelect={key => change({ palette: studioPaletteChoices(brand).find(option => option.key === key) })} />
    {group('How much can change?', <Tabs compact variant="prominent" ariaLabel="How much can change?" items={freedomOptions}
      activeKey={freedom} onChange={key => change({ freedom: key })} />)}
  </>
}

'use client'

import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Textarea } from '@/components/ui/Textarea'
import { ControlButton } from '@/components/ui/ControlButton'
import { ColorSwatch } from '@/components/ui/ColorSwatch'
import { RecipientChip } from '@/components/ui/RecipientChip'
import { Tabs } from '@/components/ui/Tabs'
import type { BrandContext } from '@/lib/brand-portal'
import { brandSwatches, freedomOptions, maxRefinementPrompt, suggestionLabels, toggleSuggestion, type StudioRefinement, type Suggestion } from '@/lib/studio-refinement'
import { colors, spacing, radius, typography } from '@/lib/tokens'

const group = (label: string, children: ReactNode) => <div style={{ display: 'grid', gap: spacing.sm, minWidth: 0 }}>
  <span style={typography.label}>{label}</span>
  {children}
</div>
const wrap = { display: 'flex', flexWrap: 'wrap', gap: spacing.xs } as const

export function RefinementComposer({ value, onChange, brand }: {
  value: StudioRefinement
  onChange: (value: StudioRefinement) => void
  brand?: BrandContext
}) {
  const id = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const { active, notes, color, palette, freedom } = value
  const swatches = brandSwatches(brand)
  const palettes = (brand?.design.palettes ?? []).filter(option => option.colors.length >= 3)
  const paletteChoice = palettes.find(option => option.name === palette?.name)
  const paletteStrip = (hexes: string[]) => <span aria-hidden style={{ display: 'inline-flex', border: `1px solid ${colors.border}`, borderRadius: radius.sm, overflow: 'hidden' }}>
    {hexes.map(hex => <span key={hex} style={{ background: hex, width: spacing.lg, height: spacing.sm }} />)}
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
        {(active.length > 0 || color || paletteChoice) && <div style={{ ...wrap, padding: spacing.sm }}>
          {active.map(label => <RecipientChip key={label} name={label} removeLabel={`Remove ${label}`} onRemove={() => toggle(label)} />)}
          {paletteChoice && <ControlButton kind="toggle" selected aria-label={`Remove colour palette ${paletteChoice.name}`} onClick={() => change({ palette: undefined })}>
            {paletteStrip(paletteChoice.colors)}
            {paletteChoice.name} ×
          </ControlButton>}
          {color && <ControlButton kind="toggle" selected aria-label={`Remove color ${color}`} onClick={() => change({ color: undefined })}>
            <span aria-hidden style={{ background: color, width: spacing.lg, height: spacing.lg, borderRadius: radius.full, border: `1px solid ${colors.border}` }} />
            {color} ×
          </ControlButton>}
        </div>}
      </div>
    </div>
    {group('Suggestions', <div role="group" aria-label="Suggestions" style={{ ...wrap, display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', justifyItems: 'start' }}>
      {suggestionLabels.map(label => <ControlButton key={label} kind="toggle" selected={active.includes(label)} aria-pressed={active.includes(label)} onClick={() => toggle(label)}>{label}</ControlButton>)}
    </div>)}
    {palettes.length === 0 && group('Color palettes', <p style={{ ...typography.body, color: colors.textSecondary, margin: 0 }}>
      Add color palettes in Settings → Brand.
    </p>)}
    {palettes.length > 0 && group('Color palettes', <div role="group" aria-label="Color palettes" style={{ ...wrap, gap: spacing.sm }}>
      {palettes.map(option => {
        const selected = paletteChoice?.name === option.name
        return <ControlButton key={option.name} kind="toggle" selected={selected} aria-pressed={selected}
          aria-label={`${option.name}: ${option.colors.join(', ')}`}
          onClick={() => change({ palette: selected ? undefined : { name: option.name, colors: option.colors } })}>
          {paletteStrip(option.colors)}
          {option.name}
        </ControlButton>
      })}
    </div>)}
    {swatches.length > 0 && group('Colors', <div role="group" aria-label="Colors" style={{ ...wrap, gap: spacing.md }}>
      {swatches.map(({ name, hex }) => <ColorSwatch key={hex} color={hex} label={`${name} ${hex}`} selected={hex === color}
        onClick={() => change({ color: hex === color ? undefined : hex })} />)}
    </div>)}
    {group('How much can change?', <Tabs compact variant="prominent" ariaLabel="How much can change?" items={freedomOptions}
      activeKey={freedom} onChange={key => change({ freedom: key })} />)}
  </>
}

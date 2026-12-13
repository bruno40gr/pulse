'use client'

import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Textarea } from '@/components/ui/Textarea'
import { ControlButton } from '@/components/ui/ControlButton'
import { ColorSwatch } from '@/components/ui/ColorSwatch'
import { RecipientChip } from '@/components/ui/RecipientChip'
import { Tabs } from '@/components/ui/Tabs'
import type { BrandContext } from '@/lib/brand-portal'
import { brandSwatches, freedomOptions, maxRefinementPrompt, suggestionLabels, toggleSuggestion, type StudioRefinement, type Suggestion } from '@/lib/studio-refinement'
import { designPalettes } from '@/lib/studio-composition'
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
  const palettePair = designPalettes.find(option => option.name === palette)
  // Two dots show the background and the accent this combination would use.
  const dots = (background: string, accent: string) => <span aria-hidden style={{ display: 'inline-flex', gap: 2 }}>
    <span style={{ background, width: spacing.sm, height: spacing.sm, borderRadius: radius.full, border: `1px solid ${colors.border}` }} />
    <span style={{ background: accent, width: spacing.sm, height: spacing.sm, borderRadius: radius.full, border: `1px solid ${colors.border}` }} />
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
        {(active.length > 0 || color || palettePair) && <div style={{ ...wrap, padding: spacing.sm }}>
          {active.map(label => <RecipientChip key={label} name={label} removeLabel={`Remove ${label}`} onRemove={() => toggle(label)} />)}
          {palettePair && <ControlButton kind="toggle" selected aria-label={`Remove color combination ${palettePair.name}`} onClick={() => change({ palette: undefined })}>
            {dots(palettePair.background, palettePair.accent)}
            {palettePair.name} ×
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
    {group('Color combinations', <div role="group" aria-label="Color combinations" style={{ ...wrap, gap: spacing.sm }}>
      {designPalettes.map(pair => {
        const selected = palettePair?.name === pair.name
        return <ControlButton key={pair.name} kind="toggle" selected={selected} aria-pressed={selected}
          aria-label={`${pair.name}: background ${pair.background}, accent ${pair.accent}`}
          onClick={() => change({ palette: selected ? undefined : pair.name })}>
          {dots(pair.background, pair.accent)}
          {pair.name}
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

'use client'

// TEMPORARY: compares the two SlidePanel copies for the ODE-69 decision.
// Delete this route once the drawer chrome converges.

import { useState } from 'react'
import { BetaSlidePanel, BetaSlidePanelHeader } from './beta'
import { MainSlidePanel, MainSlidePanelHeader } from './main'
import { Button } from '@/components/ui/Button'
import { colors, spacing, typography } from '@/lib/tokens'

const body = (label: string) => <div style={{ display: 'grid', gap: spacing.lg }}>
  <p style={{ margin: 0, color: colors.textMuted, fontSize: typography.sizeBase }}>
    {label} drawer. Same content, same width, opened from the same page.
  </p>
  {[1, 2, 3].map(index => <div key={index} style={{ display: 'grid', gap: 6 }}>
    <span style={{ fontSize: typography.sizeSm, color: colors.textMuted }}>Field {index}</span>
    <div style={{ border: `1px solid ${colors.border}`, borderRadius: 8, padding: spacing.md, fontSize: typography.sizeBase }}>Value {index}</div>
  </div>)}
  <div style={{ display: 'flex', gap: spacing.sm, justifyContent: 'flex-end' }}>
    <Button variant="secondary">Cancel</Button>
    <Button variant="primary">Save changes</Button>
  </div>
</div>

export default function DrawerCompare() {
  const [which, setWhich] = useState<'beta' | 'main' | null>(null)
  const close = () => setWhich(null)

  return <main style={{ display: 'grid', gap: spacing.xl, alignContent: 'start', padding: spacing.xl, minHeight: '100vh', background: colors.surfaceMuted, fontFamily: typography.fontSans }}>
    <div style={{ display: 'grid', gap: spacing.sm }}>
      <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: colors.text }}>Drawer chrome, two copies</h1>
      <p style={{ margin: 0, color: colors.textMuted, fontSize: typography.sizeBase }}>
        Open one, close it, open the other. Watch the header padding and height, the close control and the animation.
      </p>
    </div>
    <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
      <Button variant="secondary" onClick={() => setWhich('beta')}>Open prototype drawer</Button>
      <Button variant="secondary" onClick={() => setWhich('main')}>Open main drawer</Button>
    </div>

    <BetaSlidePanel isOpen={which === 'beta'} onClose={close} ariaLabel="Prototype drawer">
      <BetaSlidePanelHeader title="Alto Saxophone" subtitle="Prototype chrome" onClose={close} actions={<Button variant="secondary" size="sm">Action</Button>} />
      <div style={{ padding: spacing.xl }}>{body('Prototype')}</div>
    </BetaSlidePanel>

    <MainSlidePanel isOpen={which === 'main'} onClose={close} ariaLabel="Main drawer">
      <MainSlidePanelHeader title="Alto Saxophone" subtitle="Main chrome" onClose={close} actions={<Button variant="secondary" size="sm">Action</Button>} />
      <div style={{ padding: spacing.xl }}>{body('Main')}</div>
    </MainSlidePanel>
  </main>
}

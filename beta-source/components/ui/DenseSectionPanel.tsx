'use client'

import type { CSSProperties, ReactNode } from 'react'
import { spacing } from '@/beta-source/lib/tokens'
import { SurfacePanel } from './SurfacePanel'
import { SectionTitle } from './SectionTitle'

interface DenseSectionPanelProps {
  title?: ReactNode
  actions?: ReactNode
  children: ReactNode
  style?: CSSProperties
  contentStyle?: CSSProperties
  tone?: 'default' | 'muted' | 'warm'
  appearance?: 'raised' | 'flat'
  headingLevel?: 'h2' | 'h3' | 'h4'
}

export function DenseSectionPanel({ title, actions, children, style, contentStyle, tone = 'default', appearance = 'flat', headingLevel = 'h3' }: DenseSectionPanelProps) {
  return (
    <SurfacePanel tone={tone} appearance={appearance} padding={spacing.xl} style={{ display: 'flex', flexDirection: 'column', gap: spacing.lg, minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', ...style }}>
      {(title || actions) && (
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap', minWidth: 0 }}>
          {typeof title === 'string' ? <SectionTitle as={headingLevel} variant="card" style={{ marginBottom: 0 }}>{title}</SectionTitle> : title}
          {actions}
        </div>
      )}
      <div style={{ minWidth: 0, maxWidth: '100%', ...contentStyle }}>{children}</div>
    </SurfacePanel>
  )
}
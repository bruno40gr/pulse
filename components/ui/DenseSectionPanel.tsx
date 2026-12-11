'use client'

import type { CSSProperties, ReactNode } from 'react'
import { spacing } from '@/lib/tokens'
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
  unframed?: boolean
  headingLevel?: 'h2' | 'h3' | 'h4'
  headerAlignment?: 'flex-start' | 'center'
}

export function DenseSectionPanel({ title, actions, children, style, contentStyle, tone = 'default', appearance = 'flat', unframed = false, headingLevel = 'h3', headerAlignment = 'flex-start' }: DenseSectionPanelProps) {
  return (
    <SurfacePanel tone={tone} appearance={appearance} padding={unframed ? '0' : spacing.xl} style={{ display: 'flex', flexDirection: 'column', gap: spacing.lg, minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', ...(unframed ? { border: 'none', background: 'transparent', boxShadow: 'none', borderRadius: 0 } : {}), ...style }}>
      {(title || actions) && (
        <div style={{ display: 'flex', alignItems: headerAlignment, justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap', minWidth: 0 }}>
          {typeof title === 'string' ? <SectionTitle as={headingLevel} variant="card" style={{ marginBottom: 0 }}>{title}</SectionTitle> : title}
          {actions}
        </div>
      )}
      <div style={{ minWidth: 0, maxWidth: '100%', ...contentStyle }}>{children}</div>
    </SurfacePanel>
  )
}
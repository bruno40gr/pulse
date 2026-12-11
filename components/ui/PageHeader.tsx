'use client'
import { BackControl } from './BackControl'
import { ControlButton } from './ControlButton'
import { colors, typography, spacing } from '@/lib/tokens'

interface PageHeaderProps {
  title: string
  subtitle?: string
  right?: React.ReactNode
  titleAction?: React.ReactNode
  onBack?: () => void
  backLabel?: string
  singleLine?: boolean
  density?: 'default' | 'compact'
  breadcrumbs?: { label: string; onClick: () => void }[]
}

export function PageHeader({ title, subtitle, right, titleAction, onBack, backLabel = 'Back', singleLine = false, density = 'default', breadcrumbs }: PageHeaderProps) {
  if (breadcrumbs) return <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.lg, flexWrap: 'wrap', minWidth: 0 }}>
    <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, minWidth: 0 }}>
      {breadcrumbs.map((item, index) => <span key={`${item.label}:${index}`} style={{ display: 'inline-flex', alignItems: 'center', gap: spacing.sm }}><ControlButton kind="name" onClick={item.onClick}>{item.label}</ControlButton><span aria-hidden="true" style={{ color: colors.textMuted }}>/</span></span>)}
      <h1 aria-current="page" style={{ ...typography.h2, fontSize: typography.sizeLg, letterSpacing: '-0.02em', color: colors.text, margin: 0 }}>{title}</h1>
    </nav>
    {right}
  </header>
  const marginBottom = density === 'compact' ? spacing.lg : spacing['3xl']
  if (right) {
    return (
      <div style={{ marginBottom, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.lg, flexWrap: singleLine ? 'nowrap' : 'wrap' }}>
        <div style={{ flex: singleLine ? '1 1 auto' : '1 1 420px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>{onBack && <BackControl label={backLabel} onClick={onBack} />}<div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.lg, minWidth: 0 }}><h1 style={{ ...typography.h1, color: colors.text, margin: 0 }}>{title}</h1>{titleAction}</div></div>
          {subtitle && (
            <p style={{ color: colors.textSecondary, fontSize: typography.sizeMd, marginTop: spacing.xs, marginBottom: 0 }}>
              {subtitle}
            </p>
          )}
        </div>
        <div style={{ flex: '0 1 auto' }}>{right}</div>
      </div>
    )
  }

  return (
    <div style={{ marginBottom }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>{onBack && <BackControl label={backLabel} onClick={onBack} />}<div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.lg, minWidth: 0 }}><h1 style={{ ...typography.h1, color: colors.text, margin: 0 }}>{title}</h1>{titleAction}</div></div>
      {subtitle && (
        <p style={{ color: colors.textSecondary, fontSize: typography.sizeMd, marginTop: spacing.xs, marginBottom: 0 }}>
          {subtitle}
        </p>
      )}
    </div>
  )
}
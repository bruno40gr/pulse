'use client'
import { BackControl } from './BackControl'
import { Breadcrumbs, type BreadcrumbItem, type BreadcrumbVariant } from './Breadcrumbs'
import { colors, typography, spacing, pageHeaderLayout } from '@/lib/tokens'

interface PageHeaderProps {
  title: string
  titleContent?: React.ReactNode
  subtitle?: string
  right?: React.ReactNode
  titleAction?: React.ReactNode
  onBack?: () => void
  backLabel?: string
  singleLine?: boolean
  density?: 'default' | 'compact'
  /** Section / Record / Sub-view. The title is always the current page. */
  breadcrumbs?: readonly BreadcrumbItem[]
  breadcrumbVariant?: BreadcrumbVariant
  reserveBreadcrumbSpace?: boolean
}

export function PageHeader({ title, titleContent, subtitle, right, titleAction, onBack, backLabel = 'Back', singleLine = false, density = 'default', breadcrumbs, breadcrumbVariant = 'page', reserveBreadcrumbSpace = true }: PageHeaderProps) {
  if (breadcrumbs) return <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.lg, flexWrap: 'wrap', minWidth: 0, marginBottom: density === 'compact' ? spacing.lg : spacing['3xl'] }}>
    <div style={{ minWidth: 0 }}>
      <Breadcrumbs items={breadcrumbs} current={title} currentContent={titleContent} variant={breadcrumbVariant} />
      {subtitle && <p style={{ color: colors.textSecondary, fontSize: typography.sizeMd, marginTop: spacing.xs, marginBottom: 0 }}>{subtitle}</p>}
    </div>
    {breadcrumbVariant === 'page' ? <div style={{ alignSelf: 'flex-end', minWidth: 0 }}>{right}</div> : right}
  </header>
  const marginBottom = density === 'compact' ? spacing.lg : spacing['3xl']
  const paddingTop = breadcrumbVariant === 'page' && reserveBreadcrumbSpace ? pageHeaderLayout.breadcrumbHeight : 0
  if (right) {
    return (
      <div style={{ marginBottom, paddingTop, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.lg, flexWrap: singleLine ? 'nowrap' : 'wrap' }}>
        <div style={{ flex: singleLine ? '1 1 auto' : '1 1 420px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>{onBack && <BackControl label={backLabel} onClick={onBack} />}<div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.lg, minWidth: 0 }}><h1 style={{ ...typography.pageTitle, color: colors.text, margin: 0 }}>{titleContent ?? title}</h1>{titleAction}</div></div>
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
    <div style={{ marginBottom, paddingTop }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>{onBack && <BackControl label={backLabel} onClick={onBack} />}<div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.lg, minWidth: 0 }}><h1 style={{ ...typography.pageTitle, color: colors.text, margin: 0 }}>{titleContent ?? title}</h1>{titleAction}</div></div>
      {subtitle && (
        <p style={{ color: colors.textSecondary, fontSize: typography.sizeMd, marginTop: spacing.xs, marginBottom: 0 }}>
          {subtitle}
        </p>
      )}
    </div>
  )
}
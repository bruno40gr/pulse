'use client'

import { BackControl } from './BackControl'
import { useContext } from 'react'
import { DialogTitleContext } from '@/lib/useDialogLayer'
import { ControlButton } from '@/components/ui/ControlButton'
import { colors, typography, spacing } from '@/lib/tokens'
import { ProfileIdentity } from './ProfileIdentity'
import { useIsMobile } from '@/lib/useMediaQuery'
import { SlidePanelCloseContext } from './SlidePanelCloseContext'
import type { BreadcrumbItem } from './Breadcrumbs'

interface SlidePanelHeaderProps {
  title: string
  profileTransition?: boolean
  titleBadge?: React.ReactNode
  subtitle?: string
  avatar?: { firstName: string; lastName: string; size?: number; src?: string }
  onClose: () => void
  onBack?: () => void
  backLabel?: string
  breadcrumbs?: readonly BreadcrumbItem[]
  breadcrumbPlacement?: 'above' | 'subtitle'
  actions?: React.ReactNode
  wrapActionsOnMobile?: boolean
  toast?: string
  badge?: React.ReactNode
  titleSize?: string
  compact?: boolean
  /** Reserve the same identity space while switching between a profile and its workspace. */
  profileHeight?: boolean
  headingLevel?: 'h1' | 'h2'
}

export function SlidePanelHeader({
  title,
  profileTransition = false,
  titleBadge,
  subtitle,
  avatar,
  onClose,
  onBack,
  backLabel = 'Back',
  breadcrumbs,
  breadcrumbPlacement = 'above',
  actions,
  wrapActionsOnMobile = false,
  toast,
  badge,
  titleSize,
  compact,
  profileHeight = false,
  headingLevel: Heading = 'h2',
}: SlidePanelHeaderProps) {
  const titleId = useContext(DialogTitleContext)
  const requestClose = useContext(SlidePanelCloseContext)
  const detectedMobile = useIsMobile()
  const isMobile = compact ?? detectedMobile
  const trail = (breadcrumbs || []).map(item => ({ ...item, label: item.label.trim() })).filter(item => item.label)
  const breadcrumbTrail = !!trail.length && <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, minWidth: 0, overflow: 'hidden', lineHeight: 1.1 }}>
    {trail.map((item, index) => <span key={`${item.label}:${index}`} style={{ display: 'inline-flex', alignItems: 'center', gap: spacing.xs, minWidth: 0 }}>
      {item.href && !item.onClick
        ? <a href={item.href} style={{ color: colors.textSecondary, fontSize: typography.sizeSm, lineHeight: 1.1, textDecoration: 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</a>
        : item.onClick
          ? <ControlButton kind="name" type="button" onClick={item.onClick} style={{ minWidth: 0, padding: 0, color: colors.textSecondary, fontSize: typography.sizeSm, lineHeight: 1.1, fontWeight: typography.weightMedium, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</ControlButton>
          : <span style={{ color: colors.textSecondary, fontSize: typography.sizeSm, lineHeight: 1.1, whiteSpace: 'nowrap' }}>{item.label}</span>}
      <span aria-hidden="true" style={{ color: colors.textMuted, fontSize: typography.sizeSm }}>/</span>
    </span>)}
    <span aria-current="page" style={{ color: colors.textSecondary, fontSize: typography.sizeSm, lineHeight: 1.1, whiteSpace: 'nowrap' }}>{title}</span>
  </nav>

  return (
    <div style={{
      // The 48px Close target needs 2px less per side than the workspace's 44px Back target.
      padding: isMobile ? '10px 16px' : '20px 24px',
      borderBottom: `1px solid ${colors.borderLight}`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      // Actions may wrap under the title on a phone rather than squeeze it.
      flexWrap: isMobile && actions ? 'wrap' : undefined,
      flexShrink: 0,
      minHeight: profileHeight ? (isMobile ? '69px' : '96px') : isMobile ? '68px' : '88px',
      width: '100%',
      maxWidth: '100%',
      boxSizing: 'border-box',
      background: colors.surface,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, minWidth: 0, alignSelf: profileHeight ? 'flex-start' : undefined, flex: isMobile && wrapActionsOnMobile ? '1 0 100%' : 1 }}>
        {onBack && !trail.length && <BackControl label={backLabel} onClick={onBack} />}
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
          {breadcrumbPlacement === 'above' && breadcrumbTrail}
          <ProfileIdentity title={title} subtitle={subtitle} avatar={avatar ? { ...avatar, size: avatar.size || (isMobile ? 36 : 40) } : undefined} titleSize={titleSize} titleId={titleId} headingLevel={Heading} animate={profileTransition} badge={badge}>
            {titleBadge}
          </ProfileIdentity>
          {breadcrumbPlacement === 'subtitle' && breadcrumbTrail}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexShrink: 0 }}>
        {toast && (
          <span style={{ fontSize: typography.sizeSm, color: colors.textMuted, fontFamily: typography.fontSans }}>
            {toast}
          </span>
        )}
        {actions}
        <ControlButton kind="close"
          type="button"
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            ;(requestClose || onClose)()
          }}
          aria-label="Close"
        />
      </div>
    </div>
  )
}
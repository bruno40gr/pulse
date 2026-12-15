'use client'

import { useContext, type ReactNode } from 'react'
import { DialogTitleContext } from '@/lib/useDialogLayer'
import { ControlButton } from '@/components/ui/ControlButton'
import { colors, spacing, typography } from '@/lib/tokens'
import { Breadcrumbs } from './Breadcrumbs'

export interface WorkspaceCrumb { label: string; onClick?: () => void; disabled?: boolean }

/** The workspace panel keeps one trail rule: the last crumb is the current page. */
export function WorkspaceBreadcrumbs({ items }: { items: WorkspaceCrumb[] }) {
  // Panel headers retain their separate dialog title and compact inline trail.
  return <Breadcrumbs variant="inline" items={items.map(item => ({ label: item.label, onClick: item.disabled ? undefined : item.onClick }))} />
}

export function WorkspaceHeader({ title, breadcrumbs, expanded, onTogglePresentation, onClose, children }: {
  title: string
  breadcrumbs: WorkspaceCrumb[]
  expanded: boolean
  onTogglePresentation: () => void
  onClose: () => void
  children?: ReactNode
}) {
  const titleId = useContext(DialogTitleContext)
  return <header style={{ padding: spacing.lg, background: colors.surface, borderBottom: `1px solid ${colors.borderLight}`, flexShrink: 0 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: spacing.lg, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <div style={{ minWidth: 0, flex: '1 1 200px' }}><WorkspaceBreadcrumbs items={breadcrumbs} /><h1 id={titleId} style={{ ...typography.h2, margin: `${spacing.md} 0 0` }}>{title}</h1></div>
      <div style={{ display: 'flex', gap: spacing.lg, alignItems: 'center' }}>
        <ControlButton kind="link" onClick={onTogglePresentation}>{expanded ? 'Quick view' : 'Expand workspace'}</ControlButton>
        <ControlButton kind="close" aria-label="Close workspace" onClick={onClose} />
      </div>
    </div>
    {children}
  </header>
}
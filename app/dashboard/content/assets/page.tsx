'use client'

import { useEffect, useState } from 'react'
import { PageContainer, PageHeader } from '@/components/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import StudentPhotoLibrary from '@/components/settings/StudentPhotoLibrary'
import { getActiveTenantId } from '@/lib/tenant'
import { loadAccountContext } from '@/lib/account-context-client'
import { settingsStyles } from '@/components/settings/settings-styles'
import { colors, radius, spacing, typography } from '@/lib/tokens'
import type { MediaAsset } from '@/lib/media-catalog'

/**
 * Reusable media, kept apart from brand identity: approved imagery and the student
 * photo library sit here, while Brand defines what the school looks like.
 */
export default function AssetLibraryPage() {
  const tenantId = getActiveTenantId()
  const { cardS, sectionTitleS, sectionSubS } = settingsStyles
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [approvedImages, setApprovedImages] = useState<MediaAsset[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    void loadAccountContext(tenantId)
      .then(context => { if (!cancelled) setAllowed(context.canManageBrand) })
      .catch(() => { if (!cancelled) setAllowed(false) })
    return () => { cancelled = true }
  }, [tenantId])

  useEffect(() => {
    if (!allowed) return
    const controller = new AbortController()
    void fetch(`/api/media-suggestions?tenant=${encodeURIComponent(tenantId)}&source=manual`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error)
        if (!controller.signal.aborted) setApprovedImages(data.approvedImages ?? [])
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [allowed, tenantId])

  const header = <PageHeader title="Asset library" breadcrumbs={[{ label: 'Content & Creative', href: '/dashboard/website-content' }]} />

  if (allowed === null) return <PageContainer>{header}<LoadingSkeleton label="Loading assets" rows={3} /></PageContainer>
  if (!allowed) return <PageContainer>{header}<p role="alert" style={{ color: colors.error }}>You do not have access to the asset library.</p></PageContainer>

  return <PageContainer>
    {header}
    <StudentPhotoLibrary tenant={tenantId} />
    <div style={cardS}>
      <h2 style={sectionTitleS}>Media library</h2>
      <p style={sectionSubS}>Brand-approved images that appear first in Compose. Use this library to keep media on-brand and easy to reuse across messages.</p>

      <div style={{ marginTop: spacing.xl, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.md }}>
        {failed && <p role="alert" style={{ color: colors.error }}>The media library could not be loaded.</p>}
        {approvedImages?.map(asset => (
          <div key={asset.id} style={{ border: `1px solid ${colors.border}`, borderRadius: radius.lg, padding: spacing.sm, background: colors.surfaceMuted }}>
            <img src={asset.url} alt={asset.title} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: radius.md, background: colors.surface }} />
            <div style={{ marginTop: spacing.sm }}>
              <div style={{ fontSize: typography.sizeSm, fontWeight: typography.weightSemibold, color: colors.text }}>{asset.title}</div>
              <div style={{ fontSize: typography.sizeXs, color: colors.textMuted, marginTop: 2 }}>{asset.category}</div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ marginTop: spacing.xl, padding: spacing.lg, border: `1px dashed ${colors.border}`, borderRadius: radius.lg, background: colors.surface }}>
        <div style={{ fontSize: typography.sizeSm, fontWeight: typography.weightSemibold, color: colors.text }}>Manage your media</div>
        <p style={{ fontSize: typography.sizeSm, color: colors.textSecondary, lineHeight: 1.6, margin: `${spacing.xs} 0 ${spacing.md}` }}>
          Add, review, and retire approved images used across Compose.
        </p>
      </div>
    </div>
  </PageContainer>
}

'use client'

import { useEffect, useState } from 'react'
import { PageContainer, PageHeader } from '@/components/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { getActiveTenantId } from '@/lib/tenant'
import { loadAccountContext } from '@/lib/account-context-client'
import { BrandTab } from '@/app/dashboard/settings/SettingsClient'
import { settingsStyles } from '@/components/settings/settings-styles'
import { colors } from '@/lib/tokens'

/**
 * Brand lives with the work that expresses it: Content & Creative.
 * The configuration itself is unchanged; this is the same tab, at its own address.
 */
export default function BrandPage() {
  const tenantId = getActiveTenantId()
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [designSystem, setDesignSystem] = useState(false)

  useEffect(() => {
    let cancelled = false
    void loadAccountContext(tenantId)
      .then(context => { if (!cancelled) { setAllowed(context.canManageBrand); setDesignSystem(context.canAccessDesignSystem) } })
      .catch(() => { if (!cancelled) setAllowed(false) })
    return () => { cancelled = true }
  }, [tenantId])

  const header = <PageHeader title="Brand" breadcrumbs={[{ label: 'Content & Creative', href: '/dashboard/website-content' }]} />

  if (allowed === null) return <PageContainer>{header}<LoadingSkeleton label="Loading brand" rows={3} /></PageContainer>
  if (!allowed) return <PageContainer>{header}<p role="alert" style={{ color: colors.error }}>You do not have access to brand settings.</p></PageContainer>

  return <PageContainer>
    {header}
    <BrandTab tenantId={tenantId} canAccessDesignSystem={designSystem} {...settingsStyles} />
  </PageContainer>
}

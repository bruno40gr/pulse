'use client'

import { useEffect, useState } from 'react'
import { PageContainer, PageHeader } from '@/components/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { getActiveTenantId } from '@/lib/tenant'
import { loadAccountContext } from '@/lib/account-context-client'
import { BrandTab } from '@/components/settings/BrandTab'
import { colors } from '@/lib/tokens'

/**
 * Brand guidelines live with the work that expresses them: Content & Creative.
 * The brand portal keeps owning the configuration; this page presents it.
 */
export default function BrandPage() {
  const tenantId = getActiveTenantId()
  const [allowed, setAllowed] = useState<boolean | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadAccountContext(tenantId)
      .then(context => { if (!cancelled) setAllowed(context.canManageBrand) })
      .catch(() => { if (!cancelled) setAllowed(false) })
    return () => { cancelled = true }
  }, [tenantId])

  const header = <PageHeader title="Brand guidelines" breadcrumbs={[{ label: 'Content & Creative', href: '/dashboard/website-content' }]} />

  if (allowed === null) return <PageContainer>{header}<LoadingSkeleton label="Loading brand" rows={3} /></PageContainer>
  if (!allowed) return <PageContainer>{header}<p role="alert" style={{ color: colors.error }}>You do not have access to brand settings.</p></PageContainer>

  return <PageContainer>
    {header}
    <BrandTab tenantId={tenantId} />
  </PageContainer>
}

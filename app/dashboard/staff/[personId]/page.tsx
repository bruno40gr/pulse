'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import ConnectedStaffWorkProfile from '@/components/staff/ConnectedStaffWorkProfile'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { getActiveTenantId } from '@/lib/tenant'

/**
 * Staff profile in the main app. First increment: the hours screen in its real container.
 * Tabs (Info, Business information, Hours & Pay, Admin time) follow on top of this.
 */
export default function StaffProfilePage() {
  const params = useParams<{ personId: string }>()
  const router = useRouter()
  const [tenantId, setTenantId] = useState('')
  useEffect(() => { setTenantId(getActiveTenantId()) }, [])
  if (!tenantId) return <LoadingSkeleton label="Loading staff profile" />
  return <ConnectedStaffWorkProfile
    key={`${tenantId}:${params.personId}`}
    tenantId={tenantId}
    personId={params.personId}
    onClose={() => router.push('/dashboard/staff')}
  />
}

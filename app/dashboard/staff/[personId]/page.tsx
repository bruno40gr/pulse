'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import StaffProfile from './StaffProfile'
import { StaffProfileSkeleton } from '@/components/ui/WorkspaceSkeletons'
import { getActiveTenantId } from '@/lib/tenant'

export default function StaffProfilePage() {
  const params = useParams<{ personId: string }>()
  const router = useRouter()
  const [tenantId, setTenantId] = useState('')
  useEffect(() => { setTenantId(getActiveTenantId()) }, [])
  if (!tenantId) return <StaffProfileSkeleton />
  return <StaffProfile tenantId={tenantId} personId={params.personId} onClose={() => router.push('/dashboard/staff')} />
}

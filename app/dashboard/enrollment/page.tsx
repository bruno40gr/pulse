'use client'

import { useEffect, useState } from 'react'
import NativeEnrollmentHost from '@/components/enrollment/NativeEnrollmentHost'
import { getActiveTenantId } from '@/lib/tenant'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'

export default function EnrollmentPage() {
  const [tenant, setTenant] = useState('')
  useEffect(() => { setTenant(getActiveTenantId()) }, [])
  if (process.env.NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT !== 'true') return <Notice>Native enrollment is not enabled. No enrollment or schedule will be saved from this page.</Notice>
  if (!tenant) return <LoadingSkeleton label="Loading enrollment account" />
  return <NativeEnrollmentHost key={tenant} tenantId={tenant} />
}
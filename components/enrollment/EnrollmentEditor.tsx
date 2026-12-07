'use client'

import { useEffect, useState } from 'react'
import { getActiveTenantId } from '@/lib/tenant'
import { Notice } from '@/components/ui/Notice'
import { EnrollmentEditorSkeleton } from './EnrollmentEditorSkeleton'
import NativeEnrollmentHost from './NativeEnrollmentHost'

export function EnrollmentEditor({ draftId, single }: { draftId: string; single: boolean }) {
  const [tenant, setTenant] = useState('')
  useEffect(() => { setTenant(getActiveTenantId()) }, [])
  if (process.env.NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT !== 'true') return <Notice>Native enrollment is not enabled. No enrollment or schedule will be saved from this page.</Notice>
  if (!tenant) return <EnrollmentEditorSkeleton single={single} />
  return <NativeEnrollmentHost tenantId={tenant} draftId={draftId} startSingle={single} />
}

'use client'

import { useEffect, useState } from 'react'
import NativeEnrollmentHost from '@/components/enrollment/NativeEnrollmentHost'
import EnrollmentDrafts from '@/components/enrollment/EnrollmentDrafts'
import { Button } from '@/components/ui/Button'
import { getActiveTenantId } from '@/lib/tenant'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'

export default function EnrollmentPage() {
  const [tenant, setTenant] = useState('')
  // A draft id in the address is an enrolment being worked on; no id means the list of them.
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => {
    setTenant(getActiveTenantId())
    setDraft(new URLSearchParams(window.location.search).get('draft_id'))
  }, [])
  if (process.env.NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT !== 'true') return <Notice>Native enrollment is not enabled. No enrollment or schedule will be saved from this page.</Notice>
  if (!tenant) return <LoadingSkeleton label="Loading enrollment account" />
  if (draft) return <NativeEnrollmentHost key={`${tenant}:${draft}`} tenantId={tenant} draftId={draft} onClose={() => {
    window.history.replaceState(null, '', '/dashboard/enrollment')
    setDraft(null)
  }} />
  return <PageContainer>
    <PageHeader title="Enrollments and bookings" right={<Button onClick={() => window.location.assign(`/dashboard/enrollment?draft_id=${crypto.randomUUID()}`)}>+ Add booking</Button>} />
    <EnrollmentDrafts key={tenant} tenantId={tenant} onOpen={setDraft} />
  </PageContainer>
}

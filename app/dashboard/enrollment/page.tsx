'use client'

import { useEffect, useState } from 'react'
import NativeEnrollmentHost from '@/components/enrollment/NativeEnrollmentHost'
import EnrollmentDrafts from '@/components/enrollment/EnrollmentDrafts'
import { Button } from '@/components/ui/Button'
import { getActiveTenantId } from '@/lib/tenant'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'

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
  if (!draft) return <section style={{ display: 'grid', gap: 16 }}>
    <div>
      <h1 style={{ margin: 0 }}>Enrolments</h1>
      <p style={{ margin: '4px 0 0', opacity: 0.75 }}>Work in progress, and the way back into it.</p>
    </div>
    <div><Button onClick={() => window.location.assign(`/dashboard/enrollment?draft_id=${crypto.randomUUID()}`)}>Start an enrolment</Button></div>
    <EnrollmentDrafts key={tenant} tenantId={tenant} />
  </section>
  return <NativeEnrollmentHost key={`${tenant}:${draft}`} tenantId={tenant} />
}

'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ServiceOrders } from '@/components/academy/ServiceOrders'
import EnrollmentDrafts, { EnrollmentDraftTable } from '@/components/enrollment/EnrollmentDrafts'
import { AddBookingChooser, type BookingPath } from '@/components/enrollment/BookingTypeChoices'
import { Button } from '@/components/ui/Button'
import { getActiveTenantId } from '@/lib/tenant'
import { enrollmentEditorPath } from '@/lib/enrollment/enrollment-routes'
import { Notice } from '@/components/ui/Notice'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'

export default function EnrollmentPage() {
  const router = useRouter()
  const [tenant, setTenant] = useState('')
  const [choosing, setChoosing] = useState(false)
  useEffect(() => {
    const draft = new URLSearchParams(window.location.search).get('draft_id')
    if (draft) { router.replace(enrollmentEditorPath(draft)); return }
    setTenant(getActiveTenantId())
  }, [router])
  if (process.env.NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT !== 'true') return <Notice>Native enrollment is not enabled. No enrollment or schedule will be saved from this page.</Notice>

  const open = (id: string) => router.push(enrollmentEditorPath(id))
  const choose = (path: BookingPath) => {
    setChoosing(false)
    if (path === 'lesson' || path === 'single') router.push(enrollmentEditorPath(crypto.randomUUID(), path === 'single'))
    else router.push(`/dashboard/calendar?add_booking=${path}&from=chooser`)
  }
  return <PageContainer>
    <PageHeader title="Enrollments and bookings" right={<Button disabled={!tenant} onClick={() => setChoosing(true)}>+ Add booking</Button>} />
    {tenant && <ServiceOrders key={tenant} tenant={tenant} />}
    {tenant ? <EnrollmentDrafts key={tenant} tenantId={tenant} onOpen={open} /> : <EnrollmentDraftTable rows={null} />}
    {choosing && <AddBookingChooser onClose={() => setChoosing(false)} onChoose={choose} />}
  </PageContainer>
}

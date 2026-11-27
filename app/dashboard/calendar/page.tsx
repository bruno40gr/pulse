'use client'

import { useEffect, useState } from 'react'
import { getActiveTenantId } from '@/lib/tenant'
import OperationalCalendar from '@/components/calendar/OperationalCalendar'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'

export default function OperationalCalendarPage() {
  const [tenantId, setTenantId] = useState('')
  useEffect(() => { setTenantId(getActiveTenantId()) }, [])
  if (process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR !== 'true') return <Notice>Operational calendar is not enabled.</Notice>
  if (!tenantId) return <LoadingSkeleton label="Loading operational calendar" rows={5} />
  return <OperationalCalendar key={tenantId} tenantId={tenantId} />
}
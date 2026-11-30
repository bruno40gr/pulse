'use client'

import { useEffect, useRef, useState } from 'react'
import StaffWorkProfile from '@/beta-source/app/dashboard/staff/StaffWorkProfile'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Button } from '@/components/ui/Button'
import { Notice } from '@/components/ui/Notice'
import { staffWorkFields } from '@/lib/staff-work-settings'

type Loaded = { revision: number; record: SetupRecord; setup: Record<string, SetupRecord[]> }
export default function ConnectedStaffWorkProfile({ tenantId, personId, onClose }: { tenantId: string; personId: string; onClose: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState('')
  const blocked = useRef(false)
  const url = `/api/staff/work-settings?${new URLSearchParams({ tenant: tenantId, person: personId })}`
  useEffect(() => {
    const controller = new AbortController()
    void fetch(url, { cache: 'no-store', signal: controller.signal }).then(async response => {
      const value = await response.json()
      if (!response.ok) throw new Error(value.error || 'Staff settings could not be loaded.')
      if (!Number.isSafeInteger(value.revision) || value.revision < 0 || value.record?.id !== personId || !value.record.values || !value.setup || !['school', 'services', 'locations', 'policies'].every(key => Array.isArray(value.setup[key]))) throw new Error('Saved staff settings require review.')
      if (!controller.signal.aborted) setLoaded(value)
    }).catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Staff settings could not be loaded.') })
    return () => controller.abort()
  }, [url, personId])
  if (!loaded) return error ? <><Notice variant="error">{error}</Notice><Button variant="secondary" onClick={onClose}>Back to staff profile</Button></> : <LoadingSkeleton label="Loading staff qualifications and availability" rows={6} />
  return <StaffWorkProfile workOnly record={loaded.record} setup={loaded.setup} onClose={onClose} onSave={async record => {
    if (blocked.current) throw new Error('Reopen this profile before saving again. Your changes are still on this page.')
    try {
      const values = Object.fromEntries(staffWorkFields.flatMap(key => record.values[key] !== undefined ? [[key, record.values[key]]] : []))
      const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: loaded.revision, values }) })
      const result = await response.json()
      if (!response.ok) { if (response.status !== 422) blocked.current = true; throw new Error(result.error || 'Staff settings could not be saved.') }
      if (result.revision !== loaded.revision + 1 && !(result.unchanged === true && result.revision === loaded.revision)) { blocked.current = true; throw new Error('Save was not confirmed. Reopen this profile before retrying.') }
      onClose()
    } catch (cause) {
      if (!(cause instanceof Error)) blocked.current = true
      if (cause instanceof TypeError || cause instanceof SyntaxError) blocked.current = true
      throw cause
    }
  }} />
}
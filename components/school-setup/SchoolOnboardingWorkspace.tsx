'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import SchoolSetup from '@/components/academy/content-studio-prototype/school-setup/SchoolSetup'
import type { SetupRecord } from '@/components/academy/content-studio-prototype/school-setup/setup-content'
import type { FamilyPreviewData } from '@/lib/academy/academy-family-preview'
import type { MakeupPreviewState } from '@/lib/academy/academy-makeup-preview'
import {
  createAcademyWorkspaceWriter,
} from '@/lib/academy/academy-workspace-writer'
import { createAcademyWorkspaceProjection } from '@/lib/academy/academy-workspace-projection'
import { createSchoolOnboardingWorkspace } from '@/lib/academy/academy-workspace-initialization'
import { readAcademyWorkspaceResponse, validAcademyWorkspace } from '@/lib/academy/academy-workspace-storage'
import Link from 'next/link'
import EmailTemplateSettings from '@/components/settings/EmailTemplateSettings'
import AdministrativeTimeSettings from '@/components/school-settings/AdministrativeTimeSettings'
import { SchoolSetupSkeleton } from './SchoolSetupSkeleton'
import { Notice } from '@/components/ui/Notice'
import { getActiveTenantId } from '@/lib/tenant'
import { OperationalEvents } from './events/OperationalEvents'

// The school's own settings workspace. It loads and saves the signed-in school's
// configuration and nothing else: no sample school, no browser-local workspace and
// no demo seed in its initial state. The demo deployment keeps its own shell.
export default function SchoolOnboardingWorkspace({ eventsEnabled = false }: { eventsEnabled?: boolean }) {
  const params = useSearchParams()
  const tenant = params.get('tenant') || ''
  const [setup, setSetup] = useState<Record<string, SetupRecord[]> | null>(null)
  const [snapshot, setSnapshot] = useState<{ data: FamilyPreviewData; makeups: MakeupPreviewState } | null>(null)
  // Read after mount: the server cannot know the query string, and a mismatch would flash.
  const [section, setSection] = useState<string | null>(null)
  useEffect(() => { setSection(new URLSearchParams(window.location.search).get('section')) }, [])
  const [ready, setReady] = useState(false)
  const [storageError, setStorageError] = useState('')
  const [saveStatus, setSaveStatus] = useState('')
  const blockedSave = useRef(false)
  const loadedAccount = useRef<string | null | undefined>(undefined)
  const accountWriter = useRef<ReturnType<typeof createAcademyWorkspaceWriter> | null>(null)

  useEffect(() => {
    let cancelled = false
    loadedAccount.current = undefined
    accountWriter.current?.dispose()
    accountWriter.current = null
    blockedSave.current = false
    setReady(false)
    setStorageError('')
    setSaveStatus('')
    const load = async () => {
      try {
        const response = await fetch(`/api/academy/workspace${tenant ? `?tenant=${encodeURIComponent(tenant)}` : ''}`, { cache: 'no-store' })
        const result = await readAcademyWorkspaceResponse(response)
        if (!response.ok) throw new Error(result.error || 'School workspace could not be loaded.')
        // An absent account starts in the actual onboarding editor. Only its
        // existing save actions create configuration; opening performs no write.
        const initial = result.state === null && result.revision === 0
          ? createSchoolOnboardingWorkspace() : result.state
        if (!validAcademyWorkspace(initial) || initial.snapshot.data.demoSchool) throw new Error('No live school workspace has been provisioned. Sample records will not be imported.')
        if (cancelled) return
        const projection = createAcademyWorkspaceProjection(initial)
        accountWriter.current = createAcademyWorkspaceWriter({
          tenant, revision: result.revision, state: initial, request: fetch,
          prepareState: projection.persist,
          onSaved: state => { projection.acknowledge(state); setStorageError('') },
          onStatus: setSaveStatus,
          onError: (error: Error, retryable: boolean) => { blockedSave.current = !retryable; setStorageError(error.message) },
        })
        setSnapshot(projection.state.snapshot)
        setSetup(projection.state.setup)
      } catch (error) {
        if (cancelled) return
        blockedSave.current = true
        setStorageError((error as Error).message)
      }
      if (!cancelled) { loadedAccount.current = tenant; setReady(true) }
    }
    void load()
    return () => { cancelled = true; accountWriter.current?.dispose(); accountWriter.current = null; loadedAccount.current = undefined }
  }, [tenant])

  useEffect(() => {
    if (!ready || blockedSave.current || loadedAccount.current !== tenant || !setup || !snapshot) return
    void accountWriter.current?.enqueue({ snapshot, setup })
  }, [snapshot, setup, ready, tenant])

  const onSetup = useCallback((data: Record<string, SetupRecord[]>) => setSetup(data), [])
  const saveSetup = useCallback(async (data: Record<string, SetupRecord[]>) => {
    if (!ready || blockedSave.current || loadedAccount.current !== tenant || !snapshot) return false
    return accountWriter.current ? accountWriter.current.save({ snapshot, setup: data }) : false
  }, [ready, snapshot, tenant])

  if (!ready) return <SchoolSetupSkeleton section={section} />
  // A failed load must not mount an editor over a school it could not read.
  if (storageError && !accountWriter.current) return <Notice variant="error"><p>{storageError}</p><p>No changes have been written to the school account.</p><Link href="/dashboard/staff">Return to school staff</Link></Notice>
  if (!setup) return <SchoolSetupSkeleton section={section} />

  return <>{storageError && <Notice variant="error">{storageError}</Notice>}
    <SchoolSetup
      key={tenant || 'account'}
      persistenceStatus={saveStatus}
      emailTemplates={<EmailTemplateSettings tenantId={tenant || getActiveTenantId()} />}
      administrativeTime={<AdministrativeTimeSettings tenantId={tenant || getActiveTenantId()} />}
      operationalEvents={eventsEnabled ? <OperationalEvents key={`${tenant}:${params.get('event_id') || ''}`} tenant={tenant} initialEvent={params.get('event_id') || undefined} instructor={params.get('instructor_id') || undefined} /> : undefined}
      demo
      sampleNotice={false}
      configuredData={setup}
      onConfiguredChange={onSetup}
      onSaveConfigured={saveSetup}
    />
  </>
}

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import TeacherExperience from '@/beta-source/app/odeon-demo/TeacherExperience'
import type { FamilyPreviewData } from '@/beta-source/lib/academy-family-preview'
import type { MakeupPreviewState } from '@/beta-source/lib/academy-makeup-preview'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { createAcademyWorkspaceProjection } from '@/beta-source/lib/academy-workspace-projection'
import { createAcademyWorkspaceWriter } from '@/beta-source/lib/academy-workspace-writer'
import { createSchoolOnboardingWorkspace } from '@/beta-source/lib/academy-workspace-initialization'
import { readAcademyWorkspaceResponse, validAcademyWorkspace } from '@/beta-source/lib/academy-workspace-storage'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'

const emptyMakeups: MakeupPreviewState = { items: [], absences: [] }

/** The real teacher day, reusing the approved Beta teacher experience exactly. */
export default function TeacherDay() {
  const [data, setData] = useState<FamilyPreviewData | null>(null)
  const [setup, setSetup] = useState<Record<string, SetupRecord[]> | null>(null)
  const [error, setError] = useState('')
  const writer = useRef<ReturnType<typeof createAcademyWorkspaceWriter> | null>(null)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const response = await fetch('/api/academy/workspace', { cache: 'no-store' })
        const result = await readAcademyWorkspaceResponse(response)
        if (!response.ok) throw new Error(result.error || 'The teaching day could not be loaded.')
        const initial = result.state === null && result.revision === 0 ? createSchoolOnboardingWorkspace() : result.state
        if (!validAcademyWorkspace(initial)) throw new Error('No live school workspace has been provisioned.')
        if (cancelled) return
        const projection = createAcademyWorkspaceProjection(initial)
        writer.current = createAcademyWorkspaceWriter({
          tenant: '', revision: result.revision, state: initial, request: fetch,
          prepareState: projection.persist,
          onSaved: state => projection.acknowledge(state),
          onStatus() {},
          onError: cause => setError(cause.message),
        })
        setData(projection.state.snapshot.data)
        setSetup(projection.state.setup)
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'The teaching day could not be loaded.')
      }
    }
    void load()
    return () => { cancelled = true; writer.current?.dispose(); writer.current = null }
  }, [])

  useEffect(() => {
    if (!data || !setup) return
    void writer.current?.enqueue({ snapshot: { data, makeups: emptyMakeups }, setup })
  }, [data, setup])

  const updateSetup = useCallback((next: Record<string, SetupRecord[]>) => setSetup(next), [])

  if (error) return <Notice variant="error">{error}</Notice>
  if (!data || !setup) return <LoadingSkeleton label="Loading teaching day" />

  const timezone = setup.school?.[0]?.values?.timezone || 'America/Los_Angeles'
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date())

  return <TeacherExperience
    data={data}
    setup={setup}
    groups={[]}
    events={[]}
    today={today}
    onSetup={updateSetup}
  />
}

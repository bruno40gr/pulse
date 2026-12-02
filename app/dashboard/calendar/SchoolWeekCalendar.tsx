'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import AcademyCalendar from '@/beta-source/app/odeon-demo/AcademyCalendar'
import type { FamilyPreviewData } from '@/beta-source/lib/academy-family-preview'
import type { AcademyGroup } from '@/beta-source/lib/academy-explorer'
import type { MakeupPreviewState } from '@/beta-source/lib/academy-makeup-preview'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import type { CalendarOccurrence } from '@/beta-source/lib/beta-academy-calendar'
import { createAcademyWorkspaceProjection } from '@/beta-source/lib/academy-workspace-projection'
import { createAcademyWorkspaceWriter } from '@/beta-source/lib/academy-workspace-writer'
import { createSchoolOnboardingWorkspace } from '@/beta-source/lib/academy-workspace-initialization'
import { readAcademyWorkspaceResponse, validAcademyWorkspace } from '@/beta-source/lib/academy-workspace-storage'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'

const emptyMakeups: MakeupPreviewState = { items: [], absences: [] }

type BandResponse = {
  bands?: {
    name?: string
    coach?: string | null
    members?: { person_id?: string }[]
  }[]
}

/** Reuse the live band roster in the existing calendar band selector. */
function bandGroups(payload: BandResponse | null): AcademyGroup[] {
  return (payload?.bands || []).flatMap(band => {
    if (!band.name) return []
    return [{
      id: `band:${band.name}`,
      typeId: 'group-type-0',
      name: band.name,
      leader: band.coach || '',
      capacity: Math.max(band.members?.length || 0, 1),
      trialMax: 1,
      memberIds: (band.members || []).map(member => member.person_id).filter((id): id is string => Boolean(id)),
      schedule: '',
      resources: [],
      eventIds: [],
      message: '',
      stage: 'In Development' as const,
    }]
  })
}

/** The school's own week. No sample rows; nothing is fabricated when data is absent. */
export default function SchoolWeekCalendar() {
  const router = useRouter()
  const [data, setData] = useState<FamilyPreviewData | null>(null)
  const [setup, setSetup] = useState<Record<string, SetupRecord[]> | null>(null)
  const [groups, setGroups] = useState<AcademyGroup[]>([])
  const [externalOccurrences, setExternalOccurrences] = useState<CalendarOccurrence[]>([])
  const [error, setError] = useState('')
  const writer = useRef<ReturnType<typeof createAcademyWorkspaceWriter> | null>(null)
  const loaded = useRef(false)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const response = await fetch('/api/academy/workspace', { cache: 'no-store' })
        const result = await readAcademyWorkspaceResponse(response)
        if (!response.ok) throw new Error(result.error || 'School calendar could not be loaded.')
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
        const calendar = await fetch('/api/academy/operational-calendar', { cache: 'no-store' })
          .then(response => response.ok ? response.json() : { occurrences: [] })
          .catch(() => ({ occurrences: [] }))
        if (!cancelled) setExternalOccurrences(Array.isArray(calendar.occurrences) ? calendar.occurrences : [])
        const bands = await fetch('/api/bands', { cache: 'no-store' })
          .then(response => response.ok ? response.json() : null)
          .catch(() => null)
        if (!cancelled) setGroups(bandGroups(bands))
        loaded.current = true
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'School calendar could not be loaded.')
      }
    }
    void load()
    return () => { cancelled = true; writer.current?.dispose(); writer.current = null; loaded.current = false }
  }, [])

  useEffect(() => {
    if (!loaded.current || !data || !setup) return
    void writer.current?.enqueue({ snapshot: { data, makeups: emptyMakeups }, setup })
  }, [data, setup])

  const apply = useCallback((change: (current: FamilyPreviewData) => FamilyPreviewData) => {
    setData(current => (current ? change(current) : current))
  }, [])
  const updateSetup = useCallback((next: Record<string, SetupRecord[]>) => setSetup(next), [])
  const exit = useCallback(() => router.push('/dashboard'), [router])

  if (error) return <Notice variant="error">{error}</Notice>
  if (!data || !setup) return <LoadingSkeleton label="Loading school calendar" />

  // The school's own day, not UTC: after 4pm in the Pacific the UTC date is already tomorrow.
  const timezone = setup.school?.[0]?.values?.timezone || 'America/Los_Angeles'
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date())

  return <AcademyCalendar
    data={data}
    setup={setup}
    groups={groups}
    events={[]}
    load={[]}
    makeups={emptyMakeups}
    today={today}
    canCreateBookings
    canCreateLessons
    onStartLesson={() => router.push('/dashboard/enrollment')}
    externalOccurrences={externalOccurrences}
    onApply={apply}
    onSetup={updateSetup}
    onEnroll={() => router.push('/dashboard/enrollment')}
    onExit={exit}
  />
}

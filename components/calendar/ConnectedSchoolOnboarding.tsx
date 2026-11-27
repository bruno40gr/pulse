'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import SchoolSetup from '@/beta-source/app/content-studio-prototype/school-setup/SchoolSetup'
import { setupAreas, type SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { getActiveTenantId } from '@/lib/tenant'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'
import { Button } from '@/components/ui/Button'
import { readCatalogueSettings } from '@/lib/school-catalogue-settings'
import { readNativeInstructors, type NativeInstructor } from '@/lib/school-native-instructors'
import { useSchoolNavigationGuard } from '@/lib/use-school-navigation-guard'
import { emptyCalendarPolicy } from '@/lib/operational-onboarding'
import { schoolSetupRecovery } from '@/lib/school-setup-recovery'

type Setup = Record<string, SetupRecord[]>
const emptySetup = (): Setup => ({ ...Object.fromEntries(setupAreas.map(area => [area.id, []])), school: [{ id: 'school', values: { name: '', timezone: '' } }], calendarPolicy: [{ id: 'calendar-policy', values: { policy: JSON.stringify(emptyCalendarPolicy()) } }] })
async function request(tenant: string, body?: { revision: number; setup: Setup }) {
  let response: Response
  try {
    response = await fetch(`/api/academy/operational-onboarding?tenant=${encodeURIComponent(tenant)}`, { cache: 'no-store', ...(body ? { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
  } catch {
    throw new Error(body ? 'We could not confirm whether your changes were saved. Your changes are still on this page.' : 'We could not connect to load your school settings.')
  }
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Sign in again, then reload school onboarding.')
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || (body ? 'School settings could not be saved.' : 'School settings could not be loaded.'))
  return result
}

/** Existing onboarding UI; only this host owns live persistence. Never reads sample storage. */
export default function ConnectedSchoolOnboarding() {
  const [tenant, setTenant] = useState('')
  useEffect(() => { setTenant(getActiveTenantId()) }, [])
  if (!tenant) return <LoadingSkeleton label="Loading school account" />
  return <SchoolAccount key={tenant} tenant={tenant} />
}

function SchoolAccount({ tenant }: { tenant: string }) {
  const [loaded, setLoaded] = useState<{ revision: number; setup: Setup; instructors: NativeInstructor[] } | null>(null)
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false), [editorDirty, setEditorDirty] = useState(false), [accountDirty, setAccountDirty] = useState(false)
  const draft = useRef<Setup | null>(null), gate = useRef(false)
  const changed = useCallback((setup: Setup) => {
    draft.current = setup
    const dirty = Boolean(loaded && JSON.stringify(setup) !== JSON.stringify(loaded.setup))
    if (dirty) setNotice('')
    setAccountDirty(dirty)
  }, [loaded])
  useSchoolNavigationGuard(editorDirty || accountDirty || busy, !editorDirty && !busy)
  useEffect(() => {
    let active = true
    void request(tenant).then(result => {
      if (!Number.isSafeInteger(result.revision) || result.revision < 0 || result.setup != null && (typeof result.setup !== 'object' || Array.isArray(result.setup))) throw new Error('Saved school settings require review.')
      if (!active) return
      const setup = { ...emptySetup(), ...result.setup }
      if (!['school', 'services', 'locations', 'teachers', 'policies', 'plans'].every(key => Array.isArray(setup[key]))) throw new Error('Saved school settings require review.')
      readCatalogueSettings(setup)
      const instructors = readNativeInstructors(result.instructors)
      draft.current = setup; setLoaded({ revision: result.revision, setup, instructors })
    }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'School settings could not be loaded.') })
    return () => { active = false }
  }, [tenant])
  async function save() {
    if (gate.current || blocked || editorDirty || !loaded || !draft.current) return
    gate.current = true; setBusy(true); setError(''); setNotice('')
    try {
      const setup = structuredClone(draft.current)
      const result = await request(tenant, { revision: loaded.revision, setup })
      if (result.revision !== loaded.revision + 1) throw new Error('Save was not confirmed. Reload before retrying.')
      setLoaded(current => current && { ...current, revision: result.revision, setup })
      setAccountDirty(false)
      setNotice(`Saved to this school account (revision ${result.revision}). No enrollment or booking was created.`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Save could not be confirmed.'); setBlocked(true) }
    finally { gate.current = false; setBusy(false) }
  }
  function downloadRecovery() {
    if (!blocked || !loaded || !draft.current) return
    const copy = schoolSetupRecovery(tenant, loaded.revision, draft.current)
    const url = URL.createObjectURL(new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url; link.download = 'school-settings-recovery.json'; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  if (!loaded) return error ? <Notice variant="error">{error}</Notice> : <LoadingSkeleton label="Loading saved school onboarding" rows={6} />
  return <>
    <Notice>School account {tenant} · saved revision {loaded.revision}. Changes inside the tabs are drafts until you save to this school account. Existing browser/sample workspaces are not imported. Booking remains separately controlled.</Notice>
    {error && <Notice variant="error">{error} Reload before saving again.</Notice>}
    {blocked && <>
      <Notice>Before reloading, download a copy of your changes. Reloading replaces this page with the account’s saved settings. Keep the file private: it may include school and teacher contact details. Compare it with the saved account before making changes; the file does not confirm that saving succeeded.</Notice>
      <Button variant="secondary" onClick={downloadRecovery}>Download my changes</Button>
    </>}
    {notice && <Notice>{notice}</Notice>}
    <Button disabled={busy || blocked || editorDirty} onClick={() => void save()}>{busy ? 'Saving school settings…' : 'Save to school account'}</Button>
    <fieldset disabled={busy || blocked} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <SchoolSetup live embedded configuredData={loaded.setup} nativeInstructors={loaded.instructors} catalogueSource={() => ({ kind: 'school-account', setup: loaded.setup })} onConfiguredChange={changed} onDirtyChange={setEditorDirty} />
    </fieldset>
  </>
}
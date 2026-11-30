'use client'

import { useRef, useState } from 'react'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'
import { Button } from '@/components/ui/Button'
import { Notice } from '@/components/ui/Notice'
import TeacherEditor from '@/beta-source/app/content-studio-prototype/school-setup/TeacherEditor'
import { defaultLevelNames, levelIds, setupAreas, validateSetup, type SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { useSchoolNavigationGuard } from '@/lib/use-school-navigation-guard'
import { spacing } from '@/lib/tokens'
import { staffWorkSettingsError } from '@/lib/staff-work-settings'
import { readCatalogueSettings } from '@/beta-source/lib/academy-catalogue-settings'

export default function StaffWorkProfile({ record, setup, onSave, onClose, workOnly = false }: {
  record: SetupRecord
  setup: Record<string, SetupRecord[]>
  onSave: (record: SetupRecord) => void | Promise<void>
  onClose: () => void
  workOnly?: boolean
}) {
  const [values, setValues] = useState(() => ({ ...record.values }))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const dirty = JSON.stringify(values) !== JSON.stringify(record.values)
  useSchoolNavigationGuard(dirty || busy)
  const leave = () => { if (!saving.current && (!dirty || window.confirm('Discard unsaved changes?'))) onClose() }
  const configuredLevels = readCatalogueSettings(setup)?.enabledLevels || levelIds
  const levels = Object.fromEntries(configuredLevels.map(id => [id, setup.school?.[0]?.values[id] || defaultLevelNames[id]]))
  return <PageContainer>
    <PageHeader title={record.values.name} onBack={leave} backLabel="Back to staff profile" right={<div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.sm }}>
      <Button variant="secondary" disabled={busy} onClick={leave}>Cancel</Button>
      <Button type="submit" form="staff-work-profile" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button>
    </div>} />
    {error && <Notice variant="error">{error}</Notice>}
    <form id="staff-work-profile" onSubmit={async event => {
      event.preventDefault()
      if (saving.current) return
      const message = workOnly ? staffWorkSettingsError(values, setup, record.values) : validateSetup(setupAreas.find(area => area.id === 'teachers')!, values)
      if (message) { setError(message); return }
      saving.current = true; setBusy(true); setError('')
      try { await onSave({ ...record, values }) }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Staff settings could not be saved.') }
      finally { saving.current = false; setBusy(false) }
    }}>
      <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <TeacherEditor workOnly={workOnly} administrativeDuties={setup.adminResponsibilities || []} timezone={workOnly ? setup.school[0]?.values.timezone : undefined} values={values} services={setup.services} locations={setup.locations} levels={levels} bookingDefaults={setup.policies[0]?.values} onChange={next => { setValues(next); setError('') }} />
      </fieldset>
    </form>
  </PageContainer>
}
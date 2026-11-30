'use client'

import { useCallback, useEffect, useState } from 'react'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'
import { Tabs } from '@/components/ui/Tabs'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Notice } from '@/components/ui/Notice'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import TeacherSchedule from '@/beta-source/app/content-studio-prototype/school-setup/TeacherSchedule'
import TeacherPhoto from '@/beta-source/app/content-studio-prototype/school-setup/TeacherPhoto'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { spacing } from '@/lib/tokens'

type Loaded = { revision: number; record: SetupRecord; setup: Record<string, SetupRecord[]> }
const parse = <T,>(value: string | undefined, fallback: T): T => { try { return value ? JSON.parse(value) as T : fallback } catch { return fallback } }

/** A person's profile: what they can teach, what they may do, and when they work. */
export default function StaffProfile({ tenantId, personId, onClose }: { tenantId: string; personId: string; onClose: () => void }) {
  const [tab, setTab] = useState('info')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)

  const url = `/api/staff/work-settings?tenant=${encodeURIComponent(tenantId)}&person=${encodeURIComponent(personId)}`
  useEffect(() => {
    const controller = new AbortController()
    void fetch(url, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const body = await response.json().catch(() => null)
        if (!response.ok || !body?.record) throw new Error(body?.error || 'Staff profile could not be loaded.')
        setLoaded(body); setValues(body.record.values || {})
      })
      .catch(cause => { if ((cause as Error)?.name !== 'AbortError') setError((cause as Error).message) })
    return () => controller.abort()
  }, [url])

  const saveHours = useCallback(async () => {
    if (!loaded || saving) return
    setSaving(true); setStatus('Saving hours…'); setError('')
    try {
      const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: loaded.revision, values }) })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error || 'Hours could not be saved.')
      setLoaded({ ...loaded, revision: body.revision, record: { ...loaded.record, values } })
      setStatus('Hours saved.')
    } catch (cause) { setError((cause as Error).message); setStatus('') }
    finally { setSaving(false) }
  }, [loaded, saving, url, values])

  if (error && !loaded) return <Notice variant="error">{error}</Notice>
  if (!loaded) return <LoadingSkeleton label="Loading staff profile" />

  const services = loaded.setup.services || []
  const teaching = parse<{ serviceId: string; maxLevel: number }[]>(values.assignments, [])
    .map(item => { const name = services.find(service => service.id === item.serviceId)?.values.name; return name ? `${name} — Level ${item.maxLevel}` : '' })
    .filter(Boolean)
  const duties = parse<string[]>(values.adminResponsibilityIds, [])
    .map(id => (loaded.setup.adminResponsibilities || []).find(item => item.id === id)?.values.name)
    .filter(Boolean)
  const timezone = loaded.setup.school?.[0]?.values.timezone || 'America/Los_Angeles'
  const name = (values.name || `${loaded.record.values.first_name || ''} ${loaded.record.values.last_name || ''}`).trim() || 'Staff member'

  return (
    <PageContainer>
      <PageHeader title={name} />
      <Tabs ariaLabel="Staff profile sections" activeKey={tab} onChange={setTab} items={[
        { key: 'info', label: 'Info' },
        { key: 'business', label: 'Staff business information' },
        { key: 'hours', label: 'Hours & Pay' },
      ]} />
      <div style={{ display: 'grid', gap: spacing.lg, marginTop: spacing.lg }}>
        {error && <Notice variant="error">{error}</Notice>}
        {tab === 'info' && <DenseSectionPanel title="Contact details" actions={<><span role="status">{status}</span><Button onClick={saveHours} disabled={saving}>Save</Button></>}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 160px) minmax(0, 1fr)', gap: spacing.lg, alignItems: 'start' }}>
            <TeacherPhoto value={values.photo || ''} onChange={photo => setValues({ ...values, photo })} />
            <FieldGrid>
              <Input label="Name" value={values.name || ''} onChange={event => setValues({ ...values, name: event.target.value })} />
              <Input label="Email" type="email" value={values.email || ''} onChange={event => setValues({ ...values, email: event.target.value })} />
              <Input label="Phone" type="tel" value={values.phone || ''} onChange={event => setValues({ ...values, phone: event.target.value })} />
            </FieldGrid>
          </div>
        </DenseSectionPanel>}
        {tab === 'business' && <>
          <DenseSectionPanel title="Teaching qualifications">
            {teaching.length ? <ul style={{ margin: 0, paddingLeft: spacing.lg }}>{teaching.map(item => <li key={item}>{item}</li>)}</ul>
              : <p style={{ margin: 0 }}>No qualifications assigned yet.</p>}
          </DenseSectionPanel>
          <DenseSectionPanel title="Additional duties">
            {duties.length ? <ul style={{ margin: 0, paddingLeft: spacing.lg }}>{duties.map(item => <li key={item}>{item}</li>)}</ul>
              : <p style={{ margin: 0 }}>No admin duties assigned yet.</p>}
          </DenseSectionPanel>
        </>}
        {tab === 'hours' && <DenseSectionPanel title="Available hours" actions={<Button onClick={saveHours} disabled={saving}>Save hours</Button>}>
          {status && <p role="status" style={{ margin: `0 0 ${spacing.md}px` }}>{status}</p>}
          <TeacherSchedule values={values} timezone={timezone} onChange={next => setValues(next)} />
        </DenseSectionPanel>}
      </div>
    </PageContainer>
  )
}

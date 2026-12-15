'use client'

import { useCallback, useEffect, useState } from 'react'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'
import { Tabs } from '@/components/ui/Tabs'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { emptyTextStyle } from '@/components/ui/EmptyState'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Notice } from '@/components/ui/Notice'
import { StaffProfileSkeleton } from '@/components/ui/WorkspaceSkeletons'
import TeacherSchedule from '@/components/academy/content-studio-prototype/school-setup/TeacherSchedule'
import TeacherEditor from '@/components/academy/content-studio-prototype/school-setup/TeacherEditor'
import { defaultLevelNames, levelIds } from '@/lib/school-setup-content'
import type { SetupRecord } from '@/lib/school-setup-content'
import { spacing } from '@/lib/tokens'

type Loaded = { revision: number; record: SetupRecord; setup: Record<string, SetupRecord[]> }
const parseArray = <T,>(value: string | undefined): T[] => { try { return value ? JSON.parse(value) as T[] : [] } catch { return [] } }
const parse = <T,>(value: string | undefined, fallback: T): T => { try { return value ? JSON.parse(value) as T : fallback } catch { return fallback } }

/** A person's profile: what they can teach, what they may do, and when they work. */
export default function StaffProfile({ tenantId, personId, onClose }: { tenantId: string; personId: string; onClose: () => void }) {
  const [tab, setTab] = useState('info')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [contact, setContact] = useState({ first: '', last: '', email: '', phone: '' })
  const [savingContact, setSavingContact] = useState(false)
  const [editingQualifications, setEditingQualifications] = useState(false)
  const [dutyIds, setDutyIds] = useState<string[]>([])
  const [dutyStatus, setDutyStatus] = useState('')
  const [breakStatus, setBreakStatus] = useState('')

  const url = `/api/staff/work-settings?tenant=${encodeURIComponent(tenantId)}&person=${encodeURIComponent(personId)}`
  useEffect(() => {
    const controller = new AbortController()
    void fetch(url, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const body = await response.json().catch(() => null)
        if (!response.ok || !body?.record) throw new Error(body?.error || 'Staff profile could not be loaded.')
        setLoaded(body); setValues(body.record.values || {})
        setDutyIds(parseArray<string>(body.record.values?.adminResponsibilityIds))
        const full = (body.record.values?.name || '').trim().split(/\s+/)
        setContact({ first: full.slice(0, -1).join(' ') || full[0] || '', last: full.length > 1 ? full[full.length - 1] : '', email: body.record.values?.email || '', phone: body.record.values?.phone || '' })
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
    } catch (cause) {
      const message = (cause as Error).message || ''
      if (/teaching qualification/i.test(message)) {
        const serviceRows = loaded.setup.services || []
        const before = parseArray<{ serviceId: string; maxLevel: number }>(loaded.record.values.assignments)
        const after = parseArray<{ serviceId: string; maxLevel: number }>(values.assignments)
        const removed = before.filter(old => !after.some(next => next.serviceId === old.serviceId && next.maxLevel >= old.maxLevel))
        const names = removed.map(row => { const name = serviceRows.find(service => service.id === row.serviceId)?.values.name; return name ? `${name} level ${row.maxLevel}` : '' }).filter(Boolean)
        setError(names.length
          ? `${names.join(' and ')} cannot be removed yet. Lessons are already booked with this teacher at that level. Move those lessons to another teacher first, or keep the level.`
          : 'This qualification cannot be removed yet. Lessons are already booked with this teacher at that level. Move those lessons to another teacher first, or keep the level.')
        setStatus('')
        return
      }
      setError(message); setStatus('')
    }
    finally { setSaving(false) }
  }, [loaded, saving, url, values])
  const saveDuties = useCallback(async () => {
    if (!loaded || saving) return
    setSaving(true); setDutyStatus('Saving duties…'); setError('')
    try {
      const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: loaded.revision, values: { adminResponsibilityIds: JSON.stringify(dutyIds) } }) })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error || 'Duties could not be saved.')
      const nextValues = { ...loaded.record.values, adminResponsibilityIds: JSON.stringify(dutyIds) }
      setLoaded({ ...loaded, revision: body.revision, record: { ...loaded.record, values: nextValues } })
      setValues(nextValues)
      setDutyStatus('Duties saved.')
    } catch (cause) {
      setError((cause as Error).message || 'Duties could not be saved.')
      setDutyStatus('')
    }
    finally { setSaving(false) }
  }, [dutyIds, loaded, saving, url])

  const saveBreaks = useCallback(async () => {
    if (!loaded || saving) return
    setSaving(true); setBreakStatus('Saving breaks…'); setError('')
    const next = {
      waivesRestBreaks: values.waivesRestBreaks === 'yes' ? 'yes' : 'no',
      waivesMealBreaks: values.waivesMealBreaks === 'yes' ? 'yes' : 'no',
    }
    try {
      const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: loaded.revision, values: next }) })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error || 'Breaks could not be saved.')
      setLoaded({ ...loaded, revision: body.revision, record: { ...loaded.record, values: { ...loaded.record.values, ...next } } })
      setValues(current => ({ ...current, ...next }))
      setBreakStatus('Breaks saved.')
    } catch (cause) {
      setError((cause as Error).message || 'Breaks could not be saved.')
      setBreakStatus('')
    }
    finally { setSaving(false) }
  }, [loaded, saving, url, values])



  useEffect(() => {
    const controller = new AbortController()
    void fetch(`/api/contacts/${encodeURIComponent(personId)}?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(person => { if (!person) return; setContact(current => ({ first: person.first_name ?? current.first, last: person.last_name ?? current.last, email: person.email ?? current.email, phone: person.phone ?? current.phone })) })
      .catch(() => {})
    return () => controller.abort()
  }, [personId, tenantId])

  const saveContact = useCallback(async () => {
    if (savingContact) return
    setSavingContact(true); setError(''); setStatus('')
    try {
      const payload: Record<string, string> = {}
      if (contact.first.trim()) payload.first_name = contact.first.trim()
      if (contact.last.trim()) payload.last_name = contact.last.trim()
      if (contact.email.trim()) payload.email = contact.email.trim()
      if (contact.phone.trim()) payload.phone = contact.phone.trim()
      const response = await fetch(`/api/contacts/${personId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error || 'Contact details could not be saved.')
      setValues(current => ({ ...current, name: [contact.first.trim(), contact.last.trim()].filter(Boolean).join(' '), email: contact.email.trim(), phone: contact.phone.trim() }))
      setStatus('Contact details saved.')
    } catch (cause) { setError((cause as Error).message) }
    finally { setSavingContact(false) }
  }, [contact, personId, savingContact])

  if (error && !loaded) return <Notice variant="error">{error}</Notice>
  if (!loaded) return <StaffProfileSkeleton />

  const services = loaded.setup.services || []
  const teaching = parse<{ serviceId: string; maxLevel: number }[]>(values.assignments, [])
    .map(item => { const name = services.find(service => service.id === item.serviceId)?.values.name; return name ? `${name}, Level ${item.maxLevel}` : '' })
    .filter(Boolean)
  const availableDuties = (loaded.setup.adminResponsibilities || []).filter(item => item.values.enabled !== 'No')
  const timezone = loaded.setup.school?.[0]?.values.timezone || 'America/Los_Angeles'
  const levels = Object.fromEntries(levelIds.map(id => [id, loaded.setup.school?.[0]?.values?.[id] || defaultLevelNames[id]]))
  const name = (values.name || `${loaded.record.values.first_name || ''} ${loaded.record.values.last_name || ''}`).trim() || 'Staff member'

  return (
    <PageContainer>
      <PageHeader title={name} breadcrumbs={[{ label: 'Teachers & staff', href: '/dashboard/staff' }]} />
      <Tabs ariaLabel="Staff profile sections" activeKey={tab} onChange={setTab} items={[
        { key: 'info', label: 'Details' },
        { key: 'business', label: 'Qualifications' },
        { key: 'hours', label: 'Hours & Pay' },
      ]} />
      <div style={{ display: 'grid', gap: spacing.lg, marginTop: spacing.lg }}>
        {error && <Notice variant="error">{error}</Notice>}
        {tab === 'info' && <DenseSectionPanel title="Contact details" actions={<><span role="status">{savingContact ? 'Saving…' : status}</span><Button onClick={saveContact} disabled={savingContact}>Save</Button></>}>
          <FieldGrid>
            <Input label="First name" value={contact.first} onChange={event => setContact({ ...contact, first: event.target.value })} />
            <Input label="Last name" value={contact.last} onChange={event => setContact({ ...contact, last: event.target.value })} />
            <Input label="Email" type="email" value={contact.email} onChange={event => setContact({ ...contact, email: event.target.value })} />
            <Input label="Phone" type="tel" value={contact.phone} onChange={event => setContact({ ...contact, phone: event.target.value })} />
          </FieldGrid>
        </DenseSectionPanel>}
        {tab === 'business' && <>
          {editingQualifications
            ? <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm }}>
                <span role="status">{status}</span>
                <Button variant="secondary" onClick={() => setEditingQualifications(false)}>Cancel</Button>
                <Button onClick={async () => { await saveHours(); setEditingQualifications(false) }} disabled={saving}>Save</Button>
              </div>
              <TeacherEditor values={values} services={loaded.setup.services || []} locations={loaded.setup.locations || []}
                levels={levels} showAvailability={false} showAdminDuties={false} showBookingRules={false}
                onChange={next => setValues(next)} />
            </>
            : <DenseSectionPanel title="Teaching qualifications" actions={<Button variant="secondary" onClick={() => setEditingQualifications(true)}>Edit qualifications</Button>}>
              {teaching.length ? <ul style={{ margin: 0, paddingLeft: spacing.lg }}>{teaching.map(item => <li key={item}>{item}</li>)}</ul>
                : <p style={emptyTextStyle}>No qualifications assigned yet.</p>}
            </DenseSectionPanel>}
          <DenseSectionPanel title="Additional duties" actions={<><span role="status">{dutyStatus}</span><Button onClick={saveDuties} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button></>}>
            {availableDuties.length
              ? <div style={{ display: 'grid', gap: spacing.sm }}>{availableDuties.map(duty => <Checkbox key={duty.id} label={duty.values.name} checked={dutyIds.includes(duty.id)} onChange={event => setDutyIds(current => event.target.checked ? [...current, duty.id] : current.filter(id => id !== duty.id))} />)}</div>
              : <p style={emptyTextStyle}>No admin duties are set up yet.</p>}
          </DenseSectionPanel>
        </>}
        {tab === 'hours' && <>
          {status && <p role="status" style={{ margin: 0 }}>{status}</p>}
          <TeacherSchedule values={values} timezone={timezone} onChange={next => setValues(next)}
            headerAction={<Button onClick={saveHours} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>} />
          <DenseSectionPanel title="Breaks" actions={<><span role="status">{breakStatus}</span><Button onClick={saveBreaks} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button></>}>
            <div style={{ display: 'grid', gap: spacing.sm }}>
              <Checkbox label="Takes 10-minute breaks" checked={values.waivesRestBreaks !== 'yes'} onChange={event => setValues(current => ({ ...current, waivesRestBreaks: event.target.checked ? 'no' : 'yes' }))} />
              <Checkbox label="Takes lunch breaks" checked={values.waivesMealBreaks !== 'yes'} onChange={event => setValues(current => ({ ...current, waivesMealBreaks: event.target.checked ? 'no' : 'yes' }))} />
            </div>
          </DenseSectionPanel>
        </>}
      </div>
    </PageContainer>
  )
}

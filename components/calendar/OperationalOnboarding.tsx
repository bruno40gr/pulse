'use client'

import { useEffect, useState } from 'react'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { levelIds } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { calendarPolicy, initialOperationalSetup, type CalendarPolicy } from '@/lib/operational-onboarding'
import { getActiveTenantId } from '@/lib/tenant'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Notice } from '@/components/ui/Notice'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import ServiceEditor from '@/beta-source/app/content-studio-prototype/school-setup/ServiceEditor'
import TeacherSchedule from '@/beta-source/app/content-studio-prototype/school-setup/TeacherSchedule'

type Room = NonNullable<SetupRecord['rooms']>[number] & { calendarLocation?: string; calendarRoom?: string }
type School = { revision: number; setup: Record<string, SetupRecord[]> | null; instructors: { id: string; name: string }[]; series: { id: string; source_subscription_id: string; starts_on: string; through_date: string }[]; bindings: { location_id: string; room_id: string; calendar_location: string; calendar_room: string }[] }
async function request(tenant: string, init?: RequestInit): Promise<School> {
  const response = await fetch(`/api/academy/operational-onboarding?tenant=${encodeURIComponent(tenant)}`, { cache: 'no-store', ...init })
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Sign in again, then reload school onboarding.')
  const body = await response.json()
  if (!response.ok) throw new Error(body.error || 'School onboarding is unavailable.')
  return body
}
export default function OperationalOnboarding() {
  const [tenant, setTenant] = useState('')
  useEffect(() => { setTenant(getActiveTenantId()) }, [])
  if (process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR !== 'true') return <Notice>Live calendar onboarding is not enabled.</Notice>
  if (!tenant) return <LoadingSkeleton label="Loading school account" />
  return <SchoolOnboarding key={tenant} tenant={tenant} />
}
function SchoolOnboarding({ tenant }: { tenant: string }) {
  const [school, setSchool] = useState<School | null>(null)
  const [setup, setSetup] = useState<Record<string, SetupRecord[]> | null>(null)
  const [policy, setPolicy] = useState<CalendarPolicy | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [reloadRequired, setReloadRequired] = useState(false)
  const [blocks, setBlocks] = useState('[]')
  const [confirmed, setConfirmed] = useState(false)
  useEffect(() => {
    let active = true
    request(tenant).then(value => {
      if (!active) return
      const configured = value.setup || { school: [{ id: 'school', values: { name: '', timezone: '' } }], locations: [], teachers: [], services: [], policies: [] }
      const reviewed = calendarPolicy(configured)
      setSchool(value); setSetup(configured); setPolicy(reviewed); setBlocks(JSON.stringify(reviewed.blocks, null, 2))
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [tenant])
  if (!school || !setup || !policy) return error ? <Notice variant="error">{error}</Notice> : <LoadingSkeleton label="Loading saved school settings and native instructors" rows={6} />
  function row(area: string, id: string, change: Partial<SetupRecord>) {
    setNotice(''); setConfirmed(false)
    setSetup(current => current && ({ ...current, [area]: (current[area] || []).map(item => item.id === id ? { ...item, ...change } : item) }))
  }
  function roomChange(location: SetupRecord, room: Room, change: Partial<Room>) {
    row('locations', location.id, { rooms: location.rooms?.map(item => item.id === room.id ? { ...item, ...change } : item) })
  }
  async function save() {
    if (!setup || !school || !policy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const reservations = JSON.parse(blocks)
      const next = { ...setup, calendarPolicy: [{ id: 'calendar-policy', values: { policy: JSON.stringify({ ...policy, blocks: reservations }) } }] }
      const value = await request(tenant, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: school.revision, setup: next }) })
      setSetup(next); setSchool({ ...school, revision: value.revision }); setConfirmed(false)
      setNotice(`Saved to this school account (revision ${value.revision}). Calendar previews now read these settings. Missing room capacities or session reviews still block scheduling.`)
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed.'); setReloadRequired(true) }
    finally { setBusy(false) }
  }
  return <PageContainer><PageHeader title="School onboarding · live calendar" subtitle={`School account ${tenant} · saved revision ${school.revision}`} right={<Button disabled={busy || !confirmed || reloadRequired} onClick={() => void save()}>{busy ? 'Saving…' : 'Save school settings'}</Button>} />
    {error && <Notice variant="error">{error} Reload before retrying.</Notice>}{notice && <Notice>{notice}</Notice>}
    <Notice>These are shared school settings, not sample data. Capacity means everyone in the room: students, teachers, parents and assistants. Unknown capacities remain blank. Existing operational series are individual student lessons; shared group rosters are not inferred.</Notice>
    <fieldset disabled={busy || reloadRequired} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: 'grid', gap: 24 }}>
      <DenseSectionPanel title="School and timezone"><FieldGrid>
        <Input label="School name" value={setup.school?.[0]?.values.name || ''} onChange={e => row('school', setup.school[0].id, { values: { ...setup.school[0].values, name: e.target.value } })} />
        <Input label="Confirmed IANA timezone" placeholder="Area/City" hint="Saved per school and used for lesson times and daylight-saving checks. No timezone is assumed for a new school." value={setup.school?.[0]?.values.timezone || ''} onChange={e => row('school', setup.school[0].id, { values: { ...setup.school[0].values, timezone: e.target.value } })} />
      </FieldGrid></DenseSectionPanel>
      <DenseSectionPanel title="School lesson levels"><p>Level names belong to this academy. Services select the levels they offer below; a lesson length does not determine its level or format.</p><FieldGrid>
        {levelIds.map(id => <Input key={id} label={`School level name · ${id}`} value={setup.school?.[0]?.values[id] || ''} onChange={e => row('school', setup.school[0].id, { values: { ...setup.school[0].values, [id]: e.target.value } })} />)}
      </FieldGrid></DenseSectionPanel>
      <DenseSectionPanel title="Services" actions={<Button variant="secondary" onClick={() => setSetup({ ...setup, services: [...(setup.services || []), { id: crypto.randomUUID(), values: { name: '' } }] })}>Add service</Button>}>
        <p>Configure each service’s lesson lengths, formats and school levels separately. These are academy settings, not fixed software defaults. Saving semi-private or group configuration does not enable shared-session booking.</p>
        {(setup.services || []).map(service => <DenseSectionPanel key={service.id} title={service.values.name || 'New service'}>
          <Select label="Booking kind" value={service.values.bookingKind || ''} onChange={e => row('services', service.id, { values: { ...service.values, bookingKind: e.target.value } })}><option value="">Not configured</option><option value="lesson">Lesson</option>{service.values.bookingKind && service.values.bookingKind !== 'lesson' && <option value={service.values.bookingKind}>{service.values.bookingKind}</option>}</Select>
          <ServiceEditor values={{ durations: '', formats: '[]', levelIds: '[]', scheduling: '[]', planIds: '[]', ...service.values }} levelNames={setup.school?.[0]?.values || {}} enabledLevels={levelIds.filter(id => setup.school?.[0]?.values[id]?.trim())} curriculum={service.curriculum || {}} materials={[]} plans={setup.plans || []} onValue={(key, value) => row('services', service.id, { values: { ...service.values, [key]: value } })} onCurriculum={curriculum => row('services', service.id, { curriculum })} />
        </DenseSectionPanel>)}
      </DenseSectionPanel>
      {!setup.locations?.length && <DenseSectionPanel title="Room setup"><p>No locations are saved for this account. Only use the reviewed Headliner room list if this is the intended Headliner school account. Blank capacities remain unconfirmed.</p><Button variant="secondary" onClick={() => { const reviewed = initialOperationalSetup(); setConfirmed(false); setSetup({ ...setup, locations: reviewed.locations }) }}>Use owner-reviewed Headliner room list in this draft</Button></DenseSectionPanel>}
      {(setup.locations || []).map(location => <DenseSectionPanel key={location.id} title={`Rooms · ${location.values.name}`}>
        {(location.rooms || []).map(original => { const room = original as Room; const bound = school.bindings.find(b => b.location_id === location.id && b.room_id === room.id)
          return <fieldset key={room.id} style={{ border: 0, padding: '12px 0', margin: 0, minWidth: 0 }}><legend>{room.name} · {room.id}</legend><FieldGrid>
            <Input label="Total people capacity" type="number" min={1} value={room.capacity} onChange={e => roomChange(location, room, { capacity: e.target.value })} />
            <Input label="Reviewed calendar location label" disabled={Boolean(bound)} value={bound?.calendar_location || room.calendarLocation || ''} onChange={e => roomChange(location, room, { calendarLocation: e.target.value })} />
            <Input label="Reviewed calendar room label" disabled={Boolean(bound)} value={bound?.calendar_room || room.calendarRoom || ''} onChange={e => roomChange(location, room, { calendarRoom: e.target.value })} />
          </FieldGrid><p>Allowed services</p>{(setup.services || []).map(service => <label key={service.id} style={{ marginRight: 16 }}><input type="checkbox" checked={room.serviceIds.includes(service.id)} onChange={e => roomChange(location, room, { allServices: false, serviceIds: e.target.checked ? [...room.serviceIds, service.id] : room.serviceIds.filter(id => id !== service.id) })} /> {service.values.name || service.id}</label>)}
          </fieldset> })}
      </DenseSectionPanel>)}
      <DenseSectionPanel title="Native instructors and availability">
        <p>Select existing instructors by their native identity. Edit availability in the shared calendar; changes remain drafts until Save school settings. Blank hours never mean unrestricted availability.</p>
        <Select label="Add existing instructor" value="" onChange={e => { const person = school.instructors.find(i => i.id === e.target.value); if (person) setSetup({ ...setup, teachers: [...(setup.teachers || []), { id: person.id, values: { name: person.name, availability: '[]', availabilityWeeks: '[]', availabilityOverrides: '[]', timeOff: '[]' } }] }) }}>
          <option value="">Choose instructor</option>{school.instructors.filter(i => !setup.teachers?.some(t => t.id === i.id)).map(i => <option key={i.id} value={i.id}>{i.name} · {i.id}</option>)}
        </Select>
        {(setup.teachers || []).map(teacher => <DenseSectionPanel key={teacher.id} title={`${teacher.values.name} · ${teacher.id}`}>
          {!school.instructors.some(i => i.id === teacher.id) && <Notice variant="error">This is not an active native instructor ID. Remove this unverified record and select the correct instructor.</Notice>}
          <Button variant="secondary" onClick={() => setSetup({ ...setup, teachers: setup.teachers.filter(t => t.id !== teacher.id) })}>Remove availability record</Button>
          <p>Reviewed service qualifications for native enrollment. Blank means this instructor cannot receive new native enrollments.</p>
          {(setup.services || []).map(service => {
            const selected: string[] = (() => { try { const value = JSON.parse(teacher.values.serviceIds || '[]'); return Array.isArray(value) ? value : [] } catch { return [] } })()
            return <Checkbox key={service.id} label={`Qualified to teach ${service.values.name || service.id}`} checked={selected.includes(service.id)} onChange={e => row('teachers', teacher.id, { values: { ...teacher.values, serviceIds: JSON.stringify(e.target.checked ? [...selected, service.id] : selected.filter(id => id !== service.id)) } })} />
          })}
          <TeacherSchedule values={teacher.values} onChange={values => row('teachers', teacher.id, { values })} />
        </DenseSectionPanel>)}
      </DenseSectionPanel>
      <DenseSectionPanel title="Session services and total occupants">
        {!school.series.length && <Notice>No operational series are provisioned for this school. Saving onboarding does not import lessons or create a schedule.</Notice>}
        {school.series.map(series => { const reviewed = policy.series.find(s => s.series_id === series.id)
          const update = (change: Partial<CalendarPolicy['series'][number]>) => { setConfirmed(false); setPolicy({ ...policy, series: [...policy.series.filter(s => s.series_id !== series.id), { series_id: series.id, service_id: reviewed?.service_id || '', required_people: reviewed?.required_people || 0, ...change }] }) }
          return <DenseSectionPanel key={series.id} title={`Subscription ${series.source_subscription_id} · ${series.id}`}><p>{series.starts_on} through {series.through_date}</p><FieldGrid>
            <Select label="Service" value={reviewed?.service_id || ''} onChange={e => update({ service_id: e.target.value })}><option value="">Review service</option>{(setup.services || []).map(service => <option key={service.id} value={service.id}>{service.values.name || service.id}</option>)}</Select>
            <Input label="Total people, including teacher and extras" type="number" min={2} value={reviewed?.required_people || ''} onChange={e => update({ required_people: Number(e.target.value) })} />
          </FieldGrid></DenseSectionPanel> })}
      </DenseSectionPanel>
      <DenseSectionPanel title="Existing commitments review"><p>Include teaching, events, breaks, closures and outside reservations not already in this calendar. Confirm only the dates actually checked; scheduling outside this range stays blocked.</p><FieldGrid>
        <Input label="Reviewed from" type="date" value={policy.commitments_reviewed_from} onChange={e => { setConfirmed(false); setPolicy({ ...policy, commitments_reviewed_from: e.target.value }) }} />
        <Input label="Reviewed through" type="date" value={policy.commitments_reviewed_through} onChange={e => { setConfirmed(false); setPolicy({ ...policy, commitments_reviewed_through: e.target.value }) }} />
      </FieldGrid><Textarea label="Additional resource reservations" rows={6} value={blocks} hint='JSON array: {"id":"event-1","start":"2026-12-01T12:00:00","end":"2026-12-01T13:00:00","teacher_person_id":"native UUID or empty","location_id":"saved location ID","room_id":"saved room ID or empty"}' onChange={e => { setConfirmed(false); setBlocks(e.target.value) }} /></DenseSectionPanel>
      <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /> I am reviewing this school account. I confirm the explicit room bindings, native instructor identities, timezone, service assignments and total-person capacity semantics. The commitment dates cover only dates actually checked.</label>
    </fieldset>
  </PageContainer>
}
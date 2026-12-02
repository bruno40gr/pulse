'use client'

import { useEffect, useState } from 'react'
import { RecipientPicker } from '@/components/ui/RecipientPicker'
import { Select } from '@/components/ui/Select'
import { TablePersonViewToggle, type TablePersonView } from '@/components/ui/TablePersonViewToggle'
import { smsPickerGroups, smsPickerMatches, uniqueSmsPickerSelection } from '@/lib/conversation-sms-picker'
import type { MockRecipient } from '@/lib/prototype-messaging'
import { smsDestination } from '@/lib/communication-recipients'
import { formatPhoneNumber } from '@/lib/phone'
import { getActiveTenantId } from '@/lib/tenant'
import { spacing } from '@/lib/tokens'

type Band = { name: string; members?: { person_id: string }[] }
type PickerPerson = MockRecipient & { profileId?: string | null; smsContactId?: string | null }

/** Contacts identities stay intact; only the recipient presentation is grouped. */
export default function ConversationSmsRecipientPicker({ people, selected, onChange, query, onQueryChange }: {
  people: PickerPerson[]; selected: string[]; onChange: (ids: string[]) => void
  query: string; onQueryChange: (query: string) => void
}) {
  const [view, setView] = useState<TablePersonView>('family')
  const [bands, setBands] = useState<Band[]>([])
  const [bandPick, setBandPick] = useState('')
  useEffect(() => {
    const tenantId = getActiveTenantId()
    if (!tenantId) return
    const controller = new AbortController()
    void fetch(`/api/bands?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => response.ok ? await response.json() : { bands: [] })
      .then(data => { if (!controller.signal.aborted && Array.isArray(data.bands)) setBands(data.bands.filter((band: Band) => Array.isArray(band.members))) })
      .catch(() => { /* Bands are an optional shortcut; contact search remains available. */ })
    return () => controller.abort()
  }, [])
  const groups = smsPickerGroups(people)
  const selectedIds = uniqueSmsPickerSelection(people, selected)
  const contactForMember = (personId: string) => people.find(person => person.profileId === personId || person.smsContactId === personId || person.id === personId)
  const bandIds = (band: Band) => [...new Set((band.members || []).map(member => contactForMember(member.person_id)?.id).filter((id): id is string => Boolean(id)))]
  const availableBands = bands.filter(band => bandIds(band).length > 0)
  const familyOption = (group: typeof groups[number]) => ({
    id: group.id, name: group.name, detail: formatPhoneNumber(group.phone) || 'No phone number', disabled: !smsDestination(group.phone),
    children: group.members.filter(person => person.student).map(person => ({ id: person.id, name: person.student })),
  })
  const studentOption = (person: MockRecipient) => ({ id: person.id, name: person.student || person.name, detail: formatPhoneNumber(person.phone) || 'No phone number', disabled: !smsDestination(person.phone) })
  const options = view === 'family'
    ? groups.filter(group => group.members.some(person => smsPickerMatches(person, query))).map(familyOption)
    : people.filter(person => smsPickerMatches(person, query)).map(studentOption)
  const selectedOptions = groups.filter(group => group.members.some(person => selectedIds.includes(person.id))).map(familyOption)
  const groupFor = (id: string) => groups.find(group => group.members.some(person => person.id === id))
  return <RecipientPicker label="SMS recipients" detailLabel="Phone" fill compactColumns inlineControls groupedRows selectedPlacement="above" query={query} onQueryChange={onQueryChange}
    controls={<div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' }}>
      {availableBands.length > 0 && <Select aria-label="Add band" controlSize="compact" fullWidth={false} value={bandPick} onChange={event => {
        const band = availableBands.find(item => item.name === event.target.value)
        if (band) onChange([...new Set([...selectedIds, ...bandIds(band)])])
        setBandPick('')
      }}>
        <option value="">Add a band…</option>
        {availableBands.map(band => <option key={band.name} value={band.name}>{band.name}</option>)}
      </Select>}
      <TablePersonViewToggle variant="segmented" ariaLabel="Recipient view" value={view} onChange={setView} />
    </div>}
    people={options} selected={selectedOptions} selectionKey={person => groupFor(person.id)?.id || person.id}
    onTogglePerson={option => {
      const group = groupFor(option.id)
      if (!group) return
      const chosen = group.members.find(person => selectedIds.includes(person.id))
      onChange(chosen ? selectedIds.filter(id => id !== chosen.id) : [...selectedIds,
        view === 'none' ? option.id : group.members.find(person => smsPickerMatches(person, query))?.id || group.id])
    }} onChange={ids => {
      onChange(groups.filter(group => ids.includes(group.id)).map(group => group.members.find(person => selectedIds.includes(person.id))?.id
        || group.members.find(person => smsPickerMatches(person, query))?.id || group.id))
    }} />
}
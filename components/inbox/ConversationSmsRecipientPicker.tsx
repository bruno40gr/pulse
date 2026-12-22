'use client'

import { useEffect, useState } from 'react'
import { RecipientPicker } from '@/components/ui/RecipientPicker'
import { Select } from '@/components/ui/Select'
import { TablePersonViewToggle, type TablePersonView } from '@/components/ui/TablePersonViewToggle'
import { bandRecipientIds, eligibleSmsPickerSelection, smsPickerFamilyPhones, smsPickerFamilySelection, smsPickerGroups, smsPickerMatches, smsPickerName, smsPickerPhone, type SmsPickerContact } from '@/lib/conversation-sms-picker'
import { smsDestination } from '@/lib/communication-recipients'
import { formatPhoneNumber } from '@/lib/phone'
import { getActiveTenantId } from '@/lib/tenant'
import { spacing } from '@/lib/tokens'

type Band = { name: string; members?: { person_id: string }[] }
/** Contacts identities stay intact; only the recipient presentation is grouped. */
export default function ConversationSmsRecipientPicker({ people, selected, onChange, onDirect, query, onQueryChange }: {
  people: SmsPickerContact[]; selected: string[]; onChange: (ids: string[]) => void
  onDirect?: (id?: string) => void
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
  function change(ids: string[], directId?: string) {
    onDirect?.(directId)
    onChange(ids)
  }
  const groups = smsPickerGroups(people)
  const selectedIds = eligibleSmsPickerSelection(people, selected)
  const bandIds = (band: Band) => eligibleSmsPickerSelection(people, bandRecipientIds(band, people))
  const availableBands = bands.filter(band => bandIds(band).length > 0)
  const option = (person: SmsPickerContact, phoneOverride?: string) => {
    const own = smsPickerPhone(person)
    const phone = smsDestination(phoneOverride ?? own)
    return { id: person.id, name: smsPickerName(person), detail: phone ? formatPhoneNumber(phone) : 'No phone number', disabled: !phone }
  }
  const familyPhones = smsPickerFamilyPhones(groups)
  const options = view === 'family'
    ? groups.filter(group => group.members.some(person => smsPickerMatches(person, query))).flatMap(group => {
      const [head, ...members] = group.members
      // R2: the family row carries the household number; a member row carries only its own.
      return head ? [{ ...option(head, familyPhones.get(group.id)), rowKey: group.id, children: members.map(person => option(person)) }] : []
    })
    : people.filter(person => (person.smsPicker?.isStudent || !person.smsPicker?.families.length) && smsPickerMatches(person, query)).map(person => option(person))
  const selectedOptions = people.filter(person => selectedIds.includes(person.id)).map(person => option(person))
  return <RecipientPicker label="SMS recipients" detailLabel="Phone" fill compactColumns inlineControls groupedRows selectedPlacement="above" query={query} onQueryChange={onQueryChange}
    controls={<div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' }}>
      {availableBands.length > 0 && <Select aria-label="Add band" controlSize="compact" fullWidth={false} value={bandPick} onChange={event => {
        const band = availableBands.find(item => item.name === event.target.value)
        if (band) change([...new Set([...selectedIds, ...bandIds(band)])])
        setBandPick('')
      }}>
        <option value="">Add a band…</option>
        {availableBands.map(band => <option key={band.name} value={band.name}>{band.name}</option>)}
      </Select>}
      <TablePersonViewToggle variant="segmented" ariaLabel="Recipient view" value={view} onChange={setView} />
    </div>}
    onTogglePerson={person => {
      const adding = !selectedIds.includes(person.id)
      const ids = adding ? [...selectedIds, person.id] : selectedIds.filter(id => id !== person.id)
      const individual = !person.rowKey?.startsWith('family:')
      if (adding && individual && !selectedIds.length) change(ids, person.id)
      else change(eligibleSmsPickerSelection(people, smsPickerFamilySelection(groups, people, ids)))
    }}
    people={options} selected={selectedOptions} onChange={ids => change(eligibleSmsPickerSelection(people, smsPickerFamilySelection(groups, people, ids)))} />
}
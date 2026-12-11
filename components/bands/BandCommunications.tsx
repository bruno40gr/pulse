'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Mail, MessageSquare } from 'lucide-react'
import { Button, DenseSectionPanel, Notice, Select, SlidePanel, SlidePanelHeader } from '@/components/ui'
import { Checkbox } from '@/components/ui/Checkbox'
import { ControlButton } from '@/components/ui/ControlButton'
import { TableContextActionBar, TableResultsSlot } from '@/components/ui/TableWorkspaceControls'
import { GroupedList, GroupedListRow } from '@/components/ui/GroupedList'
import ContactBulkComposer from '@/components/inbox/ContactBulkComposer'
import ContactGroupEmailComposer from '@/components/inbox/ContactGroupEmailComposer'
import { colors, spacing, typography } from '@/lib/tokens'
import { getActiveTenantId } from '@/lib/tenant'
import { useIsMobile } from '@/lib/useMediaQuery'
import { PROFILE_PANEL_WIDTH } from '@/lib/conversation-display'

export type BandCommunicationMember = { person_id: string; name: string }
export type CommunicationComposeRequest = { key: number; contactIds: string[]; channel: 'sms' | 'email' }

export default function BandCommunications({ bandName, members, initialChannel, tenantId, audience = 'band', inlineComposer = false, onComposeChange, composeRequest }: {
  bandName: string; members: BandCommunicationMember[]; initialChannel?: 'sms' | 'email'; tenantId?: string; audience?: 'band' | 'event'; inlineComposer?: boolean; onComposeChange?: (active: boolean) => void; composeRequest?: CommunicationComposeRequest
}) {
  const mobile = useIsMobile()
  const [selected, setSelected] = useState<string[]>([])
  const [channel, setChannel] = useState<'sms' | 'email'>(initialChannel || 'sms')
  const [emailMode, setEmailMode] = useState<'individual' | 'shared'>('individual')
  const [compose, setCompose] = useState<{ ids: string[]; channel: 'sms' | 'email'; shared: boolean } | null>(null)
  const composeChange = useRef(onComposeChange)
  composeChange.current = onComposeChange
  const eventHistory = inlineComposer
  useEffect(() => {
    if (!eventHistory) return
    const restore = () => {
      const entry = window.history.state?.eventComposer
      const next = entry?.bandName === bandName ? entry.compose : null
      setCompose(next)
      composeChange.current?.(!!next)
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [eventHistory, bandName])
  const ids = [...new Set(members.map(member => member.person_id))]
  const selectedIds = ids.filter(id => selected.includes(id))
  const open = useCallback((contactIds: string[], selectedChannel = channel) => {
    const next = { ids: contactIds, channel: selectedChannel, shared: selectedChannel === 'email' && emailMode === 'shared' }
    if (eventHistory) window.history.pushState({ ...window.history.state, eventComposer: { bandName, compose: next } }, '', window.location.href)
    setCompose(next)
    composeChange.current?.(true)
  }, [channel, emailMode, eventHistory, bandName])
  const handledRequest = useRef<number | null>(null)
  useEffect(() => {
    if (!composeRequest || handledRequest.current === composeRequest.key) return
    handledRequest.current = composeRequest.key
    open(composeRequest.contactIds, composeRequest.channel)
  }, [composeRequest, open])
  const close = () => {
    if (eventHistory && window.history.state?.eventComposer?.bandName === bandName) {
      window.history.back()
      return
    }
    setCompose(null); onComposeChange?.(false)
  }
  const composer = compose && (compose.shared
    ? <ContactGroupEmailComposer tenantId={tenantId ?? getActiveTenantId()} contactIds={compose.ids} compact={inlineComposer} onClose={close} />
    : <ContactBulkComposer tenantId={tenantId ?? getActiveTenantId()} contactIds={compose.ids} channel={compose.channel} compact={inlineComposer} onClose={close} />)
  if (inlineComposer && compose) return <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
    {composer}
  </div>
  if (inlineComposer) return <DenseSectionPanel unframed contentStyle={{ display: 'grid', gap: spacing.md }}>
    <GroupedList label={audience === 'event' ? 'Event communication recipients' : 'Band communication recipients'} flushHeader header={<TableResultsSlot inset result={<Checkbox label={audience === 'event' ? 'Select all participants' : 'Select all band members'} disabled={!ids.length} checked={!!ids.length && selectedIds.length === ids.length} onChange={event => setSelected(event.target.checked ? ids : [])} />} contextual={!!selectedIds.length && <TableContextActionBar selectedCount={selectedIds.length} onClear={() => setSelected([])} actions={[
      { id: 'sms', label: 'Send SMS', onClick: () => open(selectedIds, 'sms') },
      { id: 'email', label: 'Send email', onClick: () => open(selectedIds, 'email') },
    ]} />} />}>
      {members.map(member => <GroupedListRow key={member.person_id}>
        <Checkbox label={member.name} checked={selectedIds.includes(member.person_id)} onChange={event => setSelected(current => event.target.checked ? [...current, member.person_id] : current.filter(id => id !== member.person_id))} />
        <div role="group" aria-label={`Message ${member.name}`} style={{ display: 'flex', gap: spacing.xs }}>
          <ControlButton kind="icon" aria-label={`Send SMS to ${member.name}`} title="SMS" onClick={() => open([member.person_id], 'sms')}><MessageSquare size={16} /></ControlButton>
          <ControlButton kind="icon" aria-label={`Send email to ${member.name}`} title="Email" onClick={() => open([member.person_id], 'email')}><Mail size={16} /></ControlButton>
        </div>
      </GroupedListRow>)}
      {!members.length && <GroupedListRow><div style={{ ...typography.bodySmall, color: colors.textSecondary }}>{audience === 'event' ? 'Add participants before sending messages.' : 'Add members to the band before sending messages.'}</div></GroupedListRow>}
    </GroupedList>
  </DenseSectionPanel>
  return <>
    <DenseSectionPanel title="Communications" actions={<Button style={mobile ? { width: '100%' } : undefined} disabled={!selectedIds.length} onClick={() => open(selectedIds)}>
      {channel === 'sms' ? <MessageSquare size={14} /> : <Mail size={14} />}Write {channel === 'sms' ? 'text message' : 'email'}{selectedIds.length ? ` (${selectedIds.length})` : ''}
    </Button>} contentStyle={{ display: 'grid', gap: spacing.lg }}>
      <div style={{ ...typography.bodySmall, color: colors.textSecondary }}>{audience === 'event' ? 'Send message to event participants or their account holders' : 'Send message to band members or their account holders'}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.lg }}>
        <Select label="Channel" value={channel} onChange={event => setChannel(event.target.value as 'sms' | 'email')}>
          <option value="sms">Text message</option><option value="email">Email</option>
        </Select>
        {channel === 'email' && <Select label="Email delivery" value={emailMode} onChange={event => setEmailMode(event.target.value as 'individual' | 'shared')}>
          <option value="individual">Individual emails</option><option value="shared">One email with CC / BCC</option>
        </Select>}
      </div>
      {channel === 'sms' ? <Notice>Each recipient gets a separate SMS—not a group text.</Notice>
        : emailMode === 'shared' && <Notice>One shared email. Recipients start in BCC for privacy; use Manage recipients to move them to CC or To.</Notice>}
      <Checkbox label={audience === 'event' ? "Select all participants" : "Select all band members"} disabled={!ids.length} checked={!!ids.length && selectedIds.length === ids.length}
        onChange={event => setSelected(event.target.checked ? ids : [])} />
      <div role="group" aria-label={audience === 'event' ? "Event communication recipients" : "Band communication recipients"}>
        {members.map(member => <div key={member.person_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm,
          paddingBlock: spacing.md, borderTop: `1px solid ${colors.borderLight}` }}>
          <Checkbox label={member.name} checked={selectedIds.includes(member.person_id)} onChange={event => setSelected(current => event.target.checked ? [...current, member.person_id] : current.filter(id => id !== member.person_id))} />
          <Button size="sm" variant="secondary" aria-label={`Message account holders for ${member.name}`} onClick={() => open([member.person_id])}>Message</Button>
        </div>)}
        {!members.length && <div style={{ ...typography.bodySmall, color: colors.textSecondary }}>{audience === 'event' ? 'Add participants before sending messages.' : 'Add members to the band before sending messages.'}</div>}
      </div>
    </DenseSectionPanel>
    {compose && <SlidePanel isOpen fullScreen={mobile} width={PROFILE_PANEL_WIDTH} ariaLabel={audience === 'event' ? "Event message composer" : "Band message composer"} onClose={() => setCompose(null)}>
      <SlidePanelHeader title={compose.channel === 'sms' ? 'Send a text message' : 'Send email'} subtitle={bandName} onBack={() => setCompose(null)} backLabel={audience === 'event' ? "Back to event recipients" : "Back to band recipients"} onClose={() => setCompose(null)} />
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        {composer}
      </div>
    </SlidePanel>}
  </>
}
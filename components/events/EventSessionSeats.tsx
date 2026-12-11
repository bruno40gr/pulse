import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { ResponsiveDataTable, type DataTableColumn } from '@/components/ui/DataGridTable'
import { PersonName } from '@/components/ui/PersonName'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { birthdayAge } from '@/lib/lead-birthday'
import { formatPhoneNumber } from '@/lib/phone'
import { colors, spacing, typography } from '@/lib/tokens'
import { Plus } from 'lucide-react'
import { eventTableWidths as widths } from '@/lib/events/event-table-layout'
import { orderedWaitlist, sessionParticipants, sessionSeats, type SeatParticipant, type SeatSession } from '@/lib/events/event-seats'

/** Shared seat composition; operational and simulated callers own their transport. */
export function EventSessionSeats({ sessions, people, disabled = false, onAdd, onRemove, onOpen, onEnroll, onMessage }: {
  sessions: SeatSession[]; people: SeatParticipant[]; disabled?: boolean;
  onAdd: (sessionId: string) => void; onRemove: (id: string) => void; onOpen: (id: string) => void;
  onEnroll?: (id: string) => void;
  onMessage?: (id: string, channel: 'sms' | 'email') => void;
}) {
  return <div style={{ display: 'grid', gap: spacing.lg, minWidth: 0 }}>{sessions.map(session => {
    const seats = sessionSeats(session, people)
    const filled = seats.filter(seat => seat.person).length
    const waiting = orderedWaitlist(sessionParticipants(people, session.id))
    const columns: DataTableColumn<(typeof seats)[number], string>[] = [
          { id: 'seat', header: 'Seat', width: widths.seat, render: seat => seat.number },
          { id: 'person', header: 'Participant', width: widths.person, render: seat => seat.person
            ? <PersonName as="button" onClick={() => { if (seat.person) onOpen(seat.person.id) }}>{seat.person.name}</PersonName>
            : <Button variant="ghost" disabled={disabled} aria-label={`Fill seat ${seat.number} in ${session.name}`} onClick={() => onAdd(session.id)}><Plus size={14} aria-hidden="true" />Add participant</Button> },
          { id: 'status', header: '', width: widths.status, render: () => null },
          { id: 'age', header: 'Age', width: widths.age, render: seat => seat.person?.dateOfBirth ? birthdayAge(seat.person.dateOfBirth) : null },
          { id: 'email', header: 'Email', width: widths.email, render: seat => seat.person?.email },
          { id: 'phone', header: 'Phone', width: widths.phone, render: seat => seat.person?.phone ? formatPhoneNumber(seat.person.phone) : null },
          { id: 'enroll', header: '', width: widths.enroll, render: () => null },
          { id: 'actions', header: '', width: widths.actions, render: seat => seat.person && !disabled && <OverflowMenu label={`Actions for ${seat.person.name}`} items={[
            ...(onMessage ? [
              { label: 'Send SMS', onSelect: () => { if (seat.person) onMessage(seat.person.id, 'sms') } },
              { label: 'Send email', onSelect: () => { if (seat.person) onMessage(seat.person.id, 'email') } },
            ] : []),
            ...(seat.person.status === 'waitlisted' && onEnroll && filled < session.capacity ? [{ label: 'Enroll', onSelect: () => { if (seat.person) onEnroll(seat.person.id) } }] : []),
            { label: 'Remove', onSelect: () => { if (seat.person) onRemove(seat.person.id) } },
          ]} /> },
    ]
    return <DenseSectionPanel unframed key={session.id} title={<div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.lg }}><h2 style={{ ...typography.h2, margin: 0 }}>{session.name}</h2><span style={{ ...typography.bodySmall, color: colors.textSecondary, fontVariantNumeric: 'tabular-nums' }}>{filled} of {session.capacity} seats filled</span></div>} headingLevel="h2" headerAlignment="center"
      actions={<Button disabled={disabled} onClick={() => onAdd(session.id)}>{filled >= session.capacity ? 'Add to waitlist' : 'Add participant'}</Button>}>
      <div style={{ display: 'grid', gap: spacing.md, minWidth: 0 }}>
        <ResponsiveDataTable style={{ fontVariantNumeric: 'tabular-nums' }} rowAlignment="center" ariaLabel={`${session.name} seats`} rows={seats} getRowKey={seat => seat.id} minDesktopWidth={960} emptyContent="No seats configured." columns={columns} />
        {!!waiting.length && <DenseSectionPanel unframed title="Waitlist" headingLevel="h3">
          <ResponsiveDataTable style={{ fontVariantNumeric: 'tabular-nums' }} rowAlignment="center" ariaLabel={`${session.name} waitlist`} rows={waiting.map((person, index) => ({ id: person.id, number: index + 1, person }))} getRowKey={seat => seat.id} minDesktopWidth={960} emptyContent="No waitlist." columns={columns} />
        </DenseSectionPanel>}
      </div>
    </DenseSectionPanel>
  })}</div>
}
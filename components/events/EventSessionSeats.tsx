import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { PersonName } from '@/components/ui/PersonName'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { birthdayAge } from '@/lib/lead-birthday'
import { formatPhoneNumber } from '@/lib/phone'
import { colors, spacing, typography } from '@/lib/tokens'
import { Plus } from 'lucide-react'
import { orderedWaitlist, sessionParticipants, sessionSeats, type SeatParticipant, type SeatSession } from '@/lib/events/event-seats'

/** Shared seat composition; operational and simulated callers own their transport. */
export function EventSessionSeats({ sessions, people, disabled = false, onAdd, onRemove, onOpen, onEnroll }: {
  sessions: SeatSession[]; people: SeatParticipant[]; disabled?: boolean;
  onAdd: (sessionId: string) => void; onRemove: (id: string) => void; onOpen: (id: string) => void;
  onEnroll?: (id: string) => void;
}) {
  return <div style={{ display: 'grid', gap: spacing.lg, minWidth: 0 }}>{sessions.map(session => {
    const seats = sessionSeats(session, people)
    const filled = seats.filter(seat => seat.person).length
    const waiting = orderedWaitlist(sessionParticipants(people, session.id))
    return <DenseSectionPanel unframed key={session.id} title={<div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.lg }}><h2 style={{ ...typography.h2, margin: 0 }}>{session.name}</h2><span style={{ ...typography.bodySmall, color: colors.textSecondary, fontVariantNumeric: 'tabular-nums' }}>{filled} of {session.capacity} seats filled</span></div>} headingLevel="h2" headerAlignment="center"
      actions={<Button disabled={disabled} onClick={() => onAdd(session.id)}>{filled >= session.capacity ? 'Add to waitlist' : 'Add participant'}</Button>}>
      <div style={{ display: 'grid', gap: spacing.md, minWidth: 0 }}>
        <ResponsiveDataTable style={{ fontVariantNumeric: 'tabular-nums' }} rowAlignment="center" ariaLabel={`${session.name} seats`} rows={seats} getRowKey={seat => seat.id} minDesktopWidth={960} emptyContent="No seats configured." columns={[
          { id: 'seat', header: 'Seat', width: '.4fr', render: seat => seat.number },
          { id: 'person', header: 'Participant', width: '2fr', render: seat => seat.person
            ? <PersonName as="button" onClick={() => { if (seat.person) onOpen(seat.person.id) }}>{seat.person.name}</PersonName>
            : <Button variant="ghost" disabled={disabled} aria-label={`Fill seat ${seat.number} in ${session.name}`} onClick={() => onAdd(session.id)}><Plus size={14} aria-hidden="true" />Add participant</Button> },
          { id: 'age', header: 'Age', width: '.5fr', render: seat => seat.person?.dateOfBirth ? birthdayAge(seat.person.dateOfBirth) : null },
          { id: 'email', header: 'Email', width: '1.5fr', render: seat => seat.person?.email },
          { id: 'phone', header: 'Phone', width: '1fr', render: seat => seat.person?.phone ? formatPhoneNumber(seat.person.phone) : null },
          { id: 'actions', header: '', width: '48px', render: seat => seat.person && !disabled && <OverflowMenu label={`Actions for ${seat.person.name}`} items={[
            { label: 'Remove', onSelect: () => { if (seat.person) onRemove(seat.person.id) } },
          ]} /> },
        ]} />
        {!!waiting.length && <DenseSectionPanel unframed title="Waitlist" headingLevel="h3">
          <ResponsiveDataTable rowAlignment="center" ariaLabel={`${session.name} waitlist`} rows={waiting} getRowKey={person => person.id} minDesktopWidth={360} emptyContent="No waitlist." columns={[
            { id: 'position', header: 'Position', width: '.4fr', render: (_, index) => index + 1 },
            { id: 'name', header: 'Participant', width: '2fr', render: person => <PersonName as="button" onClick={() => onOpen(person.id)}>{person.name}</PersonName> },
            { id: 'actions', header: '', width: '48px', render: person => !disabled && <OverflowMenu label={`Actions for ${person.name}`} items={[
              ...(onEnroll && filled < session.capacity ? [{ label: 'Enroll', onSelect: () => onEnroll(person.id) }] : []),
              { label: 'Remove', onSelect: () => onRemove(person.id) },
            ]} /> },
          ]} />
        </DenseSectionPanel>}
      </div>
    </DenseSectionPanel>
  })}</div>
}
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldLabel } from '@/components/ui/FieldLabel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { FieldValue } from '@/components/ui/FieldValue'
import { Textarea } from '@/components/ui/Textarea'
import { spacing, typography } from '@/lib/tokens'

/** Beta and operational Events share the complete participant section framing. */
export function EventParticipantSections({ counts, registerAction, children, message, onMessageChange, onSaveMessage, disabled = false, messageStatus }: {
  counts: [string, number][]; registerAction: ReactNode; children: ReactNode; message: string;
  onMessageChange: (value: string) => void; onSaveMessage: () => void; disabled?: boolean; messageStatus?: ReactNode;
}) {
  return <div style={{ display: 'grid', gap: spacing.lg, minWidth: 0 }}>
    <FieldGrid columns={3}>{counts.map(([label, count]) => <DenseSectionPanel key={label}>
      <FieldLabel>{label}</FieldLabel><FieldValue style={typography.h1}>{count}</FieldValue>
    </DenseSectionPanel>)}</FieldGrid>
    <DenseSectionPanel title="Participants" headingLevel="h2" actions={registerAction}>{children}</DenseSectionPanel>
    <DenseSectionPanel title="Participant message" actions={<Button variant="secondary" disabled={disabled} onClick={onSaveMessage}>Save draft</Button>}>
      <Textarea label="Message draft" value={message} maxLength={20000} disabled={disabled} onChange={event => onMessageChange(event.target.value)} />
      {messageStatus}
    </DenseSectionPanel>
  </div>
}
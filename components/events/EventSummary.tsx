import type { ReactNode } from 'react'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { DetailField } from '@/components/ui/DetailField'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { FieldValue } from '@/components/ui/FieldValue'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { LoadingSkeleton, SkeletonBlock } from '@/components/ui/LoadingSkeleton'
import { eventIsPaid, eventQuestions, eventSessionPrice, type ExplorerEvent } from '@/lib/academy/event-explorer'
import { spacing } from '@/lib/tokens'
import styles from './EventSummary.module.css'
import { EventPolicyLink } from './EventPolicyLink'

const stack = { display: 'grid', gap: spacing.lg, minWidth: 0, overflowWrap: 'anywhere' as const }
const money = (value: string) => value.trim() && Number.isFinite(Number(value)) && Number(value) >= 0
  ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value)) : 'Not set'

function MetadataSection({ title, children }: { title: string; children: ReactNode }) {
  return <DenseSectionPanel tone="muted" title={<SectionTitle as="h2" variant="metadata">{title}</SectionTitle>}>
    <div style={{ ...stack, gap: spacing.md }}>{children}</div>
  </DenseSectionPanel>
}

/** The same saved configuration is readable in Details and before the final save. */
export function EventSummary({ event, poster, when, instructorNames, framePoster = true }: {
  event: ExplorerEvent; poster: ReactNode; when: string; instructorNames: string[]; framePoster?: boolean
}) {
  const paid = event.payment !== 'Free' && (!event.price.trim() || eventIsPaid(event))
  const questions = eventQuestions(event)
  const posterContent = <div style={{ ...stack, gap: spacing['3xl'] }}>
    {poster}
    <section aria-label="Sessions" style={stack}>
      <SectionTitle as="h2" variant="card">Sessions</SectionTitle>
      {event.activities.map((activity, index) => <DenseSectionPanel key={activity.id} title={activity.name.trim() || `Session ${index + 1}`} headingLevel="h3" tone="muted">
        <FieldGrid>
          <DetailField label="When" value={when} />
          <DetailField label="Room" value={(activity.multipleRooms ? activity.rooms?.length ? activity.rooms : [activity.room] : [activity.room]).filter(Boolean).join(' · ') || 'To be assigned'} />
          <DetailField label="Instructor" value={instructorNames.includes(activity.teacher) ? activity.teacher : 'To be assigned'} />
          <DetailField label="Capacity" value={`${activity.capacity} ${activity.capacity === 1 ? 'participant' : 'participants'}`} />
          <DetailField label="Age range" value={activity.ages.trim() || 'All ages'} />
        </FieldGrid>
      </DenseSectionPanel>)}
    </section>
  </div>
  return <div className={styles.container}>
    <div className={styles.layout} data-event-summary="" style={{ gap: spacing.lg }}>
      <div style={stack} data-event-poster-column="">
        {framePoster ? <DenseSectionPanel>{posterContent}</DenseSectionPanel> : posterContent}
      </div>
      <div style={stack} role="region" aria-label="Event settings" data-event-settings="">
        <MetadataSection title="Pricing">
          <DetailField label="Price (USD)" value={paid ? money(event.price) : 'Free'} />
          {paid ? <>
            <DetailField label="Payment option" value={event.payment === 'Deposit' ? 'Require a deposit' : 'Pay upfront'} />
            <DetailField label="Deposit (USD)" value={event.payment === 'Deposit' ? money(event.deposit) : 'No deposit required'} />
            {event.signup !== 'Whole event' && <DetailField label="Price per session (USD)" value={money(eventSessionPrice(event))} />}
            <DetailField label="Payment methods" value={(event.paymentMethods || ['Card']).join(', ') || 'No payment methods enabled'} />
          </> : <FieldValue>No payment is due.</FieldValue>}
        </MetadataSection>
        <MetadataSection title="Registration">
          <DetailField label="Sign up for" value={event.signup} />
          <DetailField label="Access" value={event.access} />
          <DetailField label="Space hold" value={Number(event.hold) === 0 ? 'No hold' : `${event.hold} minutes`} />
          <DetailField label="Space allocation" value={event.allocation} />
          {event.message.trim() && <DetailField label="Message"><FieldValue style={{ whiteSpace: 'pre-wrap' }}>{event.message}</FieldValue></DetailField>}
        </MetadataSection>
        <MetadataSection title="Policies">
          <DetailField label="Participation agreement"><EventPolicyLink id={event.id} content={event.waiver} /></DetailField>
          <DetailField label="Cancellation"><FieldValue style={{ whiteSpace: 'pre-wrap' }}>{event.cancellation.trim() || 'Not set'}</FieldValue></DetailField>
        </MetadataSection>
        <MetadataSection title="Registration questions">
          <DetailField label="Ask participants for">
            {questions.length ? <ul style={{ margin: 0, paddingLeft: spacing.xl, ...stack, gap: spacing.sm }}>
              {questions.map(question => <li key={question}><FieldValue>{question}</FieldValue></li>)}
            </ul> : <FieldValue>No registration questions selected</FieldValue>}
          </DetailField>
        </MetadataSection>
      </div>
    </div>
  </div>
}

export function EventSummaryLoading() {
  return <LoadingSkeleton label="Loading event details"><div className={styles.container}>
    <div className={styles.layout} style={{ gap: spacing.lg }}>
      <DenseSectionPanel><div style={stack}><SkeletonBlock width="60%" height={32} /><SkeletonBlock height="24rem" /><SkeletonBlock height={64} /><FieldGrid><SkeletonBlock height={80} /><SkeletonBlock height={80} /></FieldGrid></div></DenseSectionPanel>
      <div style={stack}>{[0, 1, 2].map(index => <DenseSectionPanel key={index}><div style={stack}><SkeletonBlock width="60%" height={24} /><SkeletonBlock height={100} /></div></DenseSectionPanel>)}</div>
    </div>
  </div></LoadingSkeleton>
}
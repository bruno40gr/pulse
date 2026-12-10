'use client'

import { useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EnrollmentLayout } from '@/components/ui/EnrollmentLayout'
import { Notice } from '@/components/ui/Notice'
import { SurfacePanel } from '@/components/ui/SurfacePanel'
import { spacing } from '@/lib/tokens'
import { resumableWorkflowStep, workflowLabels, workflowStepError, workflowSteps, type WorkflowContext, type WorkflowDraft } from '@/lib/academy/academy-workflow-drafts'
import type { SetupRecord } from '../school-setup/setup-content'
import EventFields from './EventFields'
import EventReview from './EventReview'
import enrollmentStyles from '../enrollment/enrollment.module.css'
import styles from './explorer.module.css'

export type EventWorkflowDraft = Extract<WorkflowDraft, { kind: 'event' }>

/** The Events creation composition, shared by simulated and operational adapters. */
export default function EventWorkflowEditor({ initial, context, staff, locations = [], onUpdate, onSave, onComplete, persistenceBusy = false, publishingEnabled = true, title = workflowLabels.event, roomFeedback = '', staffingTargets, review, staffingEditor, editing = false }: {
  initial: EventWorkflowDraft
  context: WorkflowContext
  staff: SetupRecord[]
  locations?: SetupRecord[]
  onUpdate: (record: EventWorkflowDraft) => void
  onSave: (record: EventWorkflowDraft) => void | Promise<void>
  onComplete: (record: EventWorkflowDraft) => void | Promise<void>
  persistenceBusy?: boolean
  publishingEnabled?: boolean
  title?: string
  roomFeedback?: string
  staffingTargets?: Record<string, number>
  review?: ReactNode
  staffingEditor?: ReactNode
  editing?: boolean
}) {
  const [record, setRecord] = useState<EventWorkflowDraft>(() => ({ ...initial, step: resumableWorkflowStep(initial, context) }))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const busy = persistenceBusy || saving
  const steps = workflowSteps(record)
  const lastStep = steps.length - 1
  const patch = (next: EventWorkflowDraft) => {
    const updated = { ...next, started: true, updatedAt: new Date().toISOString() }
    setRecord(updated)
    onUpdate(updated)
    setError('')
  }
  const move = (next: number) => {
    if (busy) return
    for (let index = 0; index < next; index++) {
      const problem = workflowStepError(record, index, context)
      if (problem) { setRecord({ ...record, step: index }); setError(problem); return }
    }
    patch({ ...record, step: next, reviewedSteps: [...new Set([...record.reviewedSteps, ...Array.from({ length: next }, (_, index) => index)])] })
  }
  const persist = async (complete: boolean) => {
    if (busy) return
    if (complete) {
      const problem = steps.map((_, index) => workflowStepError(record, index, context)).find(Boolean)
      if (problem) { setError(problem); return }
    }
    setSaving(true)
    setError('')
    try {
      const updated = { ...record, started: true, updatedAt: new Date().toISOString(),
        ...(complete ? { reviewedSteps: steps.map((_, index) => index) } : {}) }
      await (complete ? onComplete(updated) : onSave(updated))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The event could not be saved. Please try again.') }
    finally { setSaving(false) }
  }
  return <EnrollmentLayout title={title} actions={<Button variant="secondary" disabled={busy} onClick={() => void persist(false)}>Save & close</Button>} steps={steps} currentStep={record.step} onStepChange={move} completedSteps={record.reviewedSteps.filter(index => !workflowStepError(record, index, context))}>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <div className={styles.workflowSingle}>
        <SurfacePanel appearance="flat" padding={spacing.xl}>
          {error && <Notice variant="error" style={{ marginBottom: spacing.xl }}>{error}</Notice>}
          <div className={styles.stack} style={{ gap: spacing['3xl'] }}>
            {record.step === lastStep
              ? review ?? <EventReview event={record.data} typeName={context.academy.eventTypes.find(type => type.id === record.data.typeId)?.name} publishingEnabled={publishingEnabled} onChange={change => patch({ ...record, data: { ...record.data, ...change } })} />
              : <EventFields embedded event={record.data} academy={context.academy} staff={staff} locations={locations} minimumStaff={staffingTargets?.[record.data.typeId || '']} showSessionStaffing={!editing} section={['details', 'activities', 'registration', 'policies'][record.step]} updateEvent={change => patch({ ...record, data: { ...record.data, ...change } })} />}
            {record.step === 1 && staffingEditor}
          </div>
          {record.step === 1 && roomFeedback && <div role="status"><Notice variant="warning">{roomFeedback}</Notice></div>}
          <div className={enrollmentStyles.formFooter}>
            {record.step > 0 ? <Button variant="ghost" onClick={() => move(record.step - 1)}><ArrowLeft size={15} aria-hidden="true" />Back</Button> : <span />}
            {record.step < lastStep ? <Button onClick={() => move(record.step + 1)}>Continue<ArrowRight size={15} aria-hidden="true" /></Button> : <Button onClick={() => void persist(true)}>{editing ? 'Save & close' : record.parentId ? 'Save & return' : 'Save event'}</Button>}
          </div>
        </SurfacePanel>
      </div>
    </fieldset>
  </EnrollmentLayout>
}
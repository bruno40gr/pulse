import type { AcademySettings } from '@/lib/academy/academy-explorer'
import { newExplorerEvent, type ExplorerEvent } from '@/lib/academy/event-explorer'
import { newWorkflowDraft, workflowProgress, type WorkflowDraft } from '@/lib/academy/academy-workflow-drafts'
import type { Catalogue } from '@/components/events/event-api'

export type EventWorkflowDraft = Extract<WorkflowDraft, { kind: 'event' }>
export type EventDraftState = ExplorerEvent & { workflow?: { step: number; reviewedSteps: number[]; completedSteps?: number } }
export type EventDraftSummary = { id: string; name: string; revision: number; updated_at: string; workflow?: EventDraftState['workflow'] }
export type StoredEventDraft = { id: string; revision: number; state: EventDraftState }

export function eventAcademy(catalogue: Catalogue): AcademySettings {
  return {
    kind: 'music', name: catalogue.school_name ?? '', groupTypes: [], groups: [], trialDiscount: 0, singleLessons: [],
    eventTypes: catalogue.event_types.map(type => ({ id: type.id, name: type.name, description: type.description, example: '', settings: '', enabled: true })),
  }
}

export function createEventDraft(catalogue: Catalogue): EventWorkflowDraft {
  const record = newWorkflowDraft('event', eventAcademy(catalogue), 'events')
  if (record.kind !== 'event') throw new Error('The event draft could not be opened.')
  return { ...record, data: { ...record.data, location: catalogue.locations.length === 1 ? catalogue.locations[0].name : '' } }
}

/** Reject incomplete/corrupt persisted shapes before controlled fields render. */
export function restoreEventDraft(saved: StoredEventDraft): EventWorkflowDraft {
  const fail = () => { throw new Error('This event draft could not be opened. Please try again.') }
  const state = saved?.state
  if (!state || saved.id !== state.id || !Number.isSafeInteger(saved.revision) || saved.revision < 1 || state.published !== false) return fail()
  const defaults = newExplorerEvent(saved.id)
  for (const key of Object.keys(defaults) as (keyof ExplorerEvent)[]) {
    if (key !== 'activities' && typeof state[key] !== typeof defaults[key]) return fail()
  }
  if (!Array.isArray(state.activities) || state.activities.some(activity => !activity ||
    ['id', 'name', 'ages', 'teacher', 'room', 'schedule'].some(key => typeof activity[key as keyof typeof activity] !== 'string') ||
    typeof activity.capacity !== 'number' || !Number.isFinite(activity.capacity) ||
    (activity.rooms !== undefined && (!Array.isArray(activity.rooms) || activity.rooms.some(room => typeof room !== 'string'))))) return fail()
  if (state.dailySchedule && (!Array.isArray(state.dailySchedule.days) || state.dailySchedule.days.some(day => typeof day !== 'string') || typeof state.dailySchedule.from !== 'string' || typeof state.dailySchedule.to !== 'string')) return fail()
  for (const values of [state.paymentMethods, state.questionChoices]) if (values !== undefined && (!Array.isArray(values) || values.some(value => typeof value !== 'string'))) return fail()
  const workflow = state.workflow ?? { step: 0, reviewedSteps: [] }
  if (!Number.isInteger(workflow.step) || workflow.step < 0 || workflow.step > 4 || !Array.isArray(workflow.reviewedSteps) || workflow.reviewedSteps.some(step => !Number.isInteger(step) || step < 0 || step > 4)) return fail()
  return { id: saved.id, kind: 'event', institution: 'music', origin: 'events', started: true,
    updatedAt: '', step: workflow.step, reviewedSteps: workflow.reviewedSteps, data: { ...state, approval: false } }
}

export function eventDraftState(record: EventWorkflowDraft): EventDraftState {
  const academy = eventAcademy({ event_types: [], locations: [] })
  const progress = workflowProgress(record, { academy, people: [], staffIds: [], events: [] })
  return { ...record.data, approval: false, published: false, workflow: { step: record.step, reviewedSteps: record.reviewedSteps, completedSteps: progress.steps.filter(step => step.complete).length } }
}
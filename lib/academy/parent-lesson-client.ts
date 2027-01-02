import type { PortalRecords } from './parent-portal-records'
import type { LessonChangePreview, LessonChangeRequestRecord } from './parent-lesson-changes'

export type ParentLesson = PortalRecords['lessons'][number]
export type ParentLessonTransport = (endpoint: 'lessons' | 'lesson-changes', body?: Record<string, unknown>, signal?: AbortSignal) => Promise<Response>
export type ParentLessonChanges = { tenant: string; refresh: () => void; transport?: ParentLessonTransport; todayOverride?: string }

export function parentLessonTransport(tenant: string, transport?: ParentLessonTransport): ParentLessonTransport {
  return transport ?? ((endpoint, body, signal) => fetch('/api/academy/parent-portal/' + endpoint + '?tenant=' + encodeURIComponent(tenant), {
    cache: 'no-store', signal, ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  }))
}

/** Every operation uses the existing session-scoped endpoint. No optimistic success. */
export async function parentLessonTimes(changes: ParentLessonChanges, lesson: ParentLesson, start: string, signal?: AbortSignal): Promise<string[]> {
  const response = await parentLessonTransport(changes.tenant, changes.transport)('lessons', { action: 'times', lesson: lesson.occurrenceId, version: lesson.options?.version, start }, signal)
  const body = await response.json().catch(() => null)
  if (!response.ok || !Array.isArray(body?.times)) throw Error('Could not verify available times.')
  return body.times
}

export async function reviewParentChange(changes: ParentLessonChanges, lesson: ParentLesson, changeType: 'move' | 'cancel', proposedStart: string | null): Promise<LessonChangePreview> {
  const response = await parentLessonTransport(changes.tenant, changes.transport)('lesson-changes', { action: 'preview', lesson: lesson.occurrenceId, scope: 'one_time', changeType, proposedStart })
  const body = await response.json().catch(() => null)
  if (!response.ok || !body?.ok || body.lesson !== lesson.occurrenceId || body.changeType !== changeType || body.scope !== 'one_time' || body.proposedStart !== proposedStart || typeof body.version !== 'string') throw Error(body?.error || 'Could not verify this lesson change.')
  return body
}

export async function submitParentChange(changes: ParentLessonChanges, lesson: ParentLesson, review: LessonChangePreview, clientRequestId: string): Promise<LessonChangeRequestRecord> {
  const response = await parentLessonTransport(changes.tenant, changes.transport)('lesson-changes', { action: 'submit', lesson: lesson.occurrenceId, scope: review.scope, changeType: review.changeType, proposedStart: review.proposedStart, version: review.version, clientRequestId })
  const body = await response.json().catch(() => null)
  const saved = body?.request
  if (!response.ok || !body?.ok || !saved || saved.occurrenceId !== lesson.occurrenceId || saved.clientRequestId !== clientRequestId || !['completed', 'pending', 'approved'].includes(saved.status)) throw Error(body?.error || 'Could not verify this change. Reload your lessons to check its status.')
  return saved
}

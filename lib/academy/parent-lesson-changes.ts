export type LessonChangeScope = 'one_time' | 'recurring'
export type LessonChangeType = 'move' | 'cancel'
export type LessonChangeExecutionMode = 'immediate' | 'staff_approval'
export type LessonChangeStatus = 'pending' | 'completed' | 'approved' | 'declined' | 'withdrawn'

export type LessonChangePreview = {
  lesson: string
  seriesId: string
  studentId: string
  scope: LessonChangeScope
  changeType: LessonChangeType
  executionMode: LessonChangeExecutionMode
  originalStart: string
  proposedStart: string | null
  durationMinutes: number
  timezone: string
  policySummary: string
  feeCents: number
  creditEffect: string
  uncertainty: string | null
  version: string
  noticeHours: number
  timely: boolean
}

export type LessonChangeHistoryItem = {
  id: string
  actorKind: 'parent' | 'staff'
  eventType: 'submitted' | 'completed' | 'withdrawn' | 'approved' | 'declined'
  detail: Record<string, unknown>
  recordedAt: string
}

export type LessonChangeRequestRecord = {
  id: string
  referenceCode: string
  clientRequestId: string
  accountId: string
  holderId: string
  holderName: string
  studentId: string
  studentName: string
  occurrenceId: string
  seriesId: string
  program: string
  teacher: string
  scope: LessonChangeScope
  changeType: LessonChangeType
  executionMode: LessonChangeExecutionMode
  status: LessonChangeStatus
  originalStart: string
  proposedStart: string | null
  durationMinutes: number
  timezone: string
  policySummary: string
  feeCents: number
  creditEffect: string
  uncertainty: string | null
  parentNote: string
  decisionBy: string | null
  decisionAt: string | null
  decisionReason: string | null
  outcomeSummary: string
  createdAt: string
  updatedAt: string
  withdrawnAt: string | null
  history: LessonChangeHistoryItem[]
}

export const WALL_MINUTE_PATTERN = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/

export function isValidWallMinute(value: unknown): value is string {
  if (typeof value !== 'string' || !WALL_MINUTE_PATTERN.test(value)) return false
  const instant = new Date(`${value}:00Z`)
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 16) === value
}

export function formatFeeCents(cents: number): string {
  if (!Number.isFinite(cents) || cents <= 0) return '$0.00'
  return `$${(cents / 100).toFixed(2)}`
}

export function lessonChangeStatusLabel(status: LessonChangeStatus): string {
  switch (status) {
    case 'pending': return 'Pending staff approval'
    case 'completed': return 'Completed'
    case 'approved': return 'Approved'
    case 'declined': return 'Declined'
    case 'withdrawn': return 'Withdrawn'
  }
}

export function lessonChangeStatusBadge(status: LessonChangeStatus): 'warning' | 'success' | 'error' | 'neutral' {
  switch (status) {
    case 'pending': return 'warning'
    case 'completed':
    case 'approved': return 'success'
    case 'declined': return 'error'
    case 'withdrawn': return 'neutral'
  }
}

export function lessonChangeScopeLabel(scope: LessonChangeScope): string {
  return scope === 'recurring' ? 'Every week going forward' : 'Just this lesson'
}

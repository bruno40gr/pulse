import {
  enrollmentDraftName,
  enrollmentDraftProgress,
  type EnrollmentDraftRecord,
} from './academy-enrollment-drafts'
import type { StaffEnrollment } from './academy-staff-enrollment'

/** One row of Enroll & Book: who it is for, what is being booked, and how far it got. */
export type EnrollmentDraftRow = {
  id: string
  revision: number
  updatedAt: string
  people: string
  format: string
  service: string
  /** What the composer will ask for next, or that there is nothing left to do. */
  nextStep: string
  progress: { steps: { id: string; label: string; complete: boolean }[]; current: number }
  complete: boolean
}

const NOTHING = '—'
const BOOKED = 'Nothing left to do'

function distinct(values: (string | undefined | null)[]) {
  return [...new Set(values.filter((value): value is string => Boolean(value && value.trim())))]
}

/**
 * Turns a saved draft row into a table row. Name and next step come from the same helpers the
 * composer uses, so the list cannot describe a draft differently from the editor.
 */
export function enrollmentDraftRow(input: {
  id: string
  revision?: number | null
  updated_at?: string | null
  record?: Partial<EnrollmentDraftRecord> | null
}): EnrollmentDraftRow {
  const record = input.record || {}
  const row = {
    id: input.id,
    revision: Number.isInteger(input.revision) ? Number(input.revision) : 0,
    updatedAt: typeof input.updated_at === 'string' ? input.updated_at : '',
  }
  if (!record.draft) {
    return {
      ...row,
      people: NOTHING,
      format: NOTHING,
      service: NOTHING,
      nextStep: record.completedAt ? BOOKED : NOTHING,
      progress: { steps: [], current: 0 },
      complete: Boolean(record.completedAt),
    }
  }
  const draft: StaffEnrollment = {
    ...record.draft,
    lessons: record.draft.lessons ?? [],
    additionalStudents: record.draft.additionalStudents ?? [],
    student: record.draft.student ?? null,
    contact: record.draft.contact ?? null,
  }
  const saved: EnrollmentDraftRecord = {
    ...record,
    id: input.id,
    step: record.step ?? 0,
    reviewedSteps: record.reviewedSteps ?? [],
    updatedAt: record.updatedAt || row.updatedAt,
    started: record.started ?? false,
    draft,
  }
  const progress = enrollmentDraftProgress(saved)
  const next = progress.steps[progress.current]
  return {
    ...row,
    people: enrollmentDraftName(saved),
    format: distinct(draft.lessons.map(lesson => lesson.service)).join(', ') || NOTHING,
    service: distinct(draft.lessons.map(lesson => lesson.instrument)).join(', ') || NOTHING,
    nextStep: saved.completedAt ? BOOKED : next && !next.complete ? next.label : BOOKED,
    progress,
    complete: Boolean(saved.completedAt),
  }
}


import type { EnrollmentDraftRecord } from './academy-enrollment-drafts'

/** One row of the enrolment process: what is in progress, for whom, and where it stopped. */
export type EnrollmentDraftRow = {
  id: string
  revision: number
  updatedAt: string
  student: string
  step: string
  status: 'In progress' | 'Completed'
}

const STEPS = ['Student', 'Lessons', 'Times', 'Pricing & payment']

/**
 * Turns a saved draft row into something a table can show. Everything the process needs is already in
 * the record; nothing is inferred from the draft's JSON beyond the fields named here.
 */
export function enrollmentDraftRow(input: {
  id: string
  revision?: number | null
  updated_at?: string | null
  record?: Partial<EnrollmentDraftRecord> | null
}): EnrollmentDraftRow {
  const record = input.record || {}
  const draft = record.draft
  const person = draft?.student || draft?.contact || null
  const name = person ? `${person.firstName || ''} ${person.lastName || ''}`.trim() : ''
  const step = Number.isInteger(record.step) ? Math.min(Math.max(Number(record.step), 0), STEPS.length - 1) : 0
  return {
    id: input.id,
    revision: Number.isInteger(input.revision) ? Number(input.revision) : 0,
    updatedAt: typeof input.updated_at === 'string' ? input.updated_at : '',
    student: name || 'No student chosen yet',
    step: STEPS[step],
    status: record.completedAt ? 'Completed' : 'In progress',
  }
}

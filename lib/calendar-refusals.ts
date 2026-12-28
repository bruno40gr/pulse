/**
 * Every refusal the calendar gateway can return, in the owner's language.
 *
 * A refusal is an answer, not a failure: the caller needs to know whether to
 * reload, retry, or go and fix a setting in school onboarding. Anything that is
 * not listed here stays unexplained on purpose - inventing a reason for an
 * unknown database message is worse than admitting the change was not confirmed.
 */
export type CalendarRefusal = {
  error: string
  /** 409 the reviewed state moved, 422 a setting blocks it, 403 permission, 404 gone. */
  status: number
  /** The fix is in school setup, not in retrying. */
  configurationRequired?: boolean
}

const blocked = 'Scheduling is blocked until saved school settings, timezone and resource identities are verified. Calendar cancellation remains available.'
const needsSetup = (error: string): CalendarRefusal => ({ error, status: 422, configurationRequired: true })

const refusals: Record<string, CalendarRefusal> = {
  'Calendar resource overlap': { error: 'That time is already taken for this teacher, room or student.', status: 409 },
  'Stale calendar revision': { error: 'This schedule changed since it was reviewed. Reload before moving the lesson.', status: 409 },
  'Private cancellation only': { error: 'This cancellation requires a single private lesson. Review the roster.', status: 422 },
  'Review existing makeup': { error: 'A makeup is linked to this lesson. Review the credit before changing it.', status: 409 },
  'Review makeup policy': { error: 'Check the cancellation notice, makeup rules and expiry in School Onboarding.', status: 422 },
  'Calendar preview changed; review again': { error: 'The schedule changed while you were reviewing. Review the new options.', status: 409 },
  'Calendar owner authorization required': { error: 'Only the school owner can change the calendar.', status: 403 },
  'Lesson not found or no longer movable': { error: 'That lesson is no longer movable.', status: 404 },
  'Room capacity exceeded (all occupants including staff)': needsSetup('This lesson exceeds the saved room capacity. Count students, teachers and other occupants; choose a larger room or correct the reviewed headcount.'),
  'Outside teacher availability': needsSetup("This time is outside the instructor's saved availability. Choose an available time or review school onboarding."),
  'Teacher time off': needsSetup('The instructor has time off during this lesson.'),
  'External reservation conflict': needsSetup('The instructor or room has another saved reservation at this time.'),
  'Room does not support this service': needsSetup("The selected room is not configured for this lesson's service."),
  'Exact room capacity required': needsSetup('This room has no confirmed capacity. Save its exact capacity in school onboarding first.'),
  'Room identity requires owner review': needsSetup('Bind this calendar room to its saved onboarding room before scheduling.'),
  'Native teacher availability required': needsSetup('Select this native instructor and save their availability in school onboarding first.'),
  'Existing commitments must be reviewed through the booking horizon': needsSetup('The proposed schedule extends beyond the dates reviewed for existing commitments. Review those dates in school onboarding first.'),
  'Session service and total occupants require owner review': needsSetup("Review this lesson's service and total occupants in school onboarding first."),
  'Saved school settings required before scheduling': needsSetup(blocked),
  'Saved school timezone requires verification': needsSetup(blocked),
  'School resource verification required before scheduling': needsSetup(blocked),
}

export function calendarRefusal(message: string): CalendarRefusal | null {
  return refusals[(message || '').trim()] || null
}

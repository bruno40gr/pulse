/** A rejected schedule proposal returns the editor to the affected lesson. */
export class EnrollmentTimeError extends Error {
  constructor(public readonly lessonId: string, message: string) { super(message) }
}

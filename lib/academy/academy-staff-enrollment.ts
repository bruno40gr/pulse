/**
 * One module owns the enrolment rules: `lib/enrollment/academy-staff-enrollment.ts`.
 *
 * The prototype kept its own copy and the copies disagreed: the prototype's
 * `enrollmentStepError` had no notion of the school's configured services, so a lesson
 * length the school does not teach was accepted in the demo and refused in the product.
 * The export surfaces were identical, so this is a re-export rather than a port.
 *
 * `Platform › ODE-70` keeps it that way: `scripts/security/enrollment-single-source.test.cjs`
 * fails if a copy reappears here or a fourth one is created elsewhere.
 */
export * from '@/lib/enrollment/academy-staff-enrollment'

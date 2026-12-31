import { createHash } from 'node:crypto'
import type { SetupRecord } from './school-setup-content'
import { subscriptionRate } from './contact-subscription-rate'
import { bookingRates } from './academy/booking-invoice'
import type { CalendarBooking } from './academy/academy-calendar-booking'

export type SchedulingChangeKind =
  | 'reschedule_one_time'
  | 'reschedule_recurring'
  | 'cancel_lesson'
  | 'cancel_booking'
  | 'missed_lesson'
  | 'change_terms'
  | 'reversal'

export type ChangeInitiator = 'family' | 'teacher' | 'school' | 'staff'
export type MonetaryCreditPolicy = 'lesson_makeup_only' | 'allow_monetary_credit'
export type BillingBasis = 'Fixed amount' | 'Per scheduled lesson' | 'One-off booking'

export type SchoolConsequencePolicy = {
  policySource: 'policy' | 'default'
  noticeHours: number
  timelyLessonOutcome: 'issue a makeup' | 'no makeup'
  lateLessonOutcome: 'issue a makeup' | 'no makeup'
  expiryMonths: number
  monetaryCreditPolicy: MonetaryCreditPolicy
  /** Optional one-off booking cancellation policy (reuses booking_cancellation_preview keys). */
  bookingCancellation?: {
    noticeHours: number
    timelyAction: 'waive' | 'retain' | 'review'
    lateAction: 'waive' | 'retain' | 'review'
    paidAction: 'refund' | 'credit' | 'review'
  }
}

export type InvoiceSnapshot = {
  id: string
  cents: number
  credit: number
  paid: number
  draft: boolean
  hasPriorReturns?: boolean
}

export type CreditSnapshot = {
  id?: string
  status?: 'available' | 'booked' | 'used' | 'expired' | 'forfeited'
  expiresAt?: string | null
  availableCount: number
  bookedCount: number
}

export type SchedulingConsequenceInput = {
  kind: SchedulingChangeKind
  initiator: ChangeInitiator
  scope: 'occurrence' | 'series_from_date' | 'booking' | 'reversal'
  policy: SchoolConsequencePolicy
  billingBasis: BillingBasis
  /** Hours before lesson/booking start at preview time (negative if already started). */
  hoursAhead: number | null
  /** Current lesson/booking arrangement. */
  current: {
    occurrenceId?: string
    seriesId?: string
    bookingId?: string
    durationMinutes: number
    serviceId?: string
    planId?: string
    levelId?: string
    rateCents?: number | null
    perLessonCents?: number | null
    isBookedMakeup?: boolean
    attendanceStatus?: 'Present' | 'Excused absence' | 'No-show'
  }
  /** Proposed arrangement (omitted for pure cancellation or reversal). */
  proposed?: {
    durationMinutes?: number
    serviceId?: string
    planId?: string
    levelId?: string
    rateCents?: number | null
    perLessonCents?: number | null
    /** Net change in billable scheduled lessons inside the current billed period (for Per scheduled lesson plans). */
    billableLessonDelta?: number
    /** Remaining lessons in the current billed period affected by a duration/service/pricing change. */
    affectedLessonsInPeriod?: number
    /** Total lessons in the current billed period (for Fixed amount proration). */
    totalLessonsInPeriod?: number
    /** Whether a one-time move crosses out of the currently invoiced billing period. */
    crossesBillingPeriod?: boolean
  }
  /** Optional saved setup catalogue so duration/service/pricing changes resolve verified rates. */
  setup?: Record<string, SetupRecord[]>
  /** Optional one-off CalendarBooking when evaluating a one-off service/studio/rehearsal change. */
  booking?: CalendarBooking
  invoice?: InvoiceSnapshot | null
  credits: CreditSnapshot
  /** Present when kind === 'reversal'. */
  reversal?: {
    priorProposalId: string
    priorAdjustmentCents: number
    priorAccountCreditCents: number
    priorRefundReviewCents: number
    priorCreditId?: string | null
    priorCreditStatus?: 'available' | 'booked' | 'used' | 'expired' | 'forfeited' | null
    priorSeriesSuperseded?: boolean
    priorManualReturnRecorded?: boolean
  }
  /** Opaque state tokens bound into the confirmation fingerprint so stale approvals fail cleanly. */
  stateVersions: {
    calendarRevision: number | null
    settingsRevision: number | null
    invoiceUpdatedAt?: string | null
  }
}

export type MakeupCreditConsequence = {
  action: 'none' | 'preserve' | 'issue' | 'return_available' | 'return_expired' | 'forfeit' | 'consume' | 'void_on_reversal' | 'review'
  delta: number
  availableBefore: number
  availableAfter: number
  bookedBefore: number
  bookedAfter: number
  noticeHours: number | null
  timely: boolean | null
  expiryMonths: number | null
  policySource: 'policy' | 'default'
  summary: string
}

export type FinancialConsequence = {
  adjustmentKind: 'none' | 'supplemental_charge' | 'invoice_credit' | 'invoice_waiver' | 'account_credit' | 'refund_review' | 'reversal' | 'staff_review'
  /** Signed change applied to the invoice/account balance (+ adds amount owed, - reduces amount owed). */
  balanceDeltaCents: number
  additionalChargeCents: number
  waiveCents: number
  accountCreditCents: number
  /** Outsourced payment refund amount requiring manual return/review (never auto-disbursed). */
  refundReviewCents: number
  outstandingBeforeCents: number
  outstandingAfterCents: number
  subscriptionMigration: boolean
  summary: string
}

export type SchedulingConsequencePreview = {
  kind: SchedulingChangeKind
  initiator: ChangeInitiator
  scope: SchedulingConsequenceInput['scope']
  canConfirm: boolean
  requiresReview: boolean
  reviewReasons: string[]
  makeup: MakeupCreditConsequence
  financial: FinancialConsequence
  headlines: string[]
  fingerprint: string
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function formatCentsUsd(cents: number): string {
  const abs = Math.abs(cents)
  const formatted = `$${(abs / 100).toFixed(2)}`
  return cents < 0 ? `-${formatted}` : formatted
}

export function outstandingOf(invoice: InvoiceSnapshot | null | undefined): number {
  if (!invoice || invoice.draft) return 0
  return Math.max(0, invoice.cents - invoice.credit - invoice.paid)
}

function resolveCatalogueDelta(input: SchedulingConsequenceInput): {
  oldRateCents: number | null
  newRateCents: number | null
  verified: boolean
  reason?: string
} {
  if (input.billingBasis === 'One-off booking' && input.setup && input.booking && input.proposed) {
    const proposedBooking: CalendarBooking = {
      ...input.booking,
      duration: input.proposed.durationMinutes ?? input.booking.duration,
      serviceId: input.proposed.serviceId ?? input.booking.serviceId,
    }
    const oldRates = bookingRates(input.setup, input.booking)
    const newRates = bookingRates(input.setup, proposedBooking)
    const oldCents = input.current.rateCents ?? (oldRates.length === 1 ? oldRates[0].cents : null)
    const newCents = input.proposed.rateCents ?? (newRates.length === 1 ? newRates[0].cents : null)
    if (oldCents === null || newCents === null) {
      return { oldRateCents: oldCents, newRateCents: newCents, verified: false, reason: 'Booking rate is not verified in school setup; owner review required.' }
    }
    return { oldRateCents: oldCents, newRateCents: newCents, verified: true }
  }

  if (input.setup && input.current.serviceId && input.current.planId && input.current.levelId && input.proposed) {
    const currentResolved = input.current.rateCents !== undefined && input.current.rateCents !== null
      ? { amountCents: input.current.rateCents }
      : subscriptionRate(input.setup, {
          service: input.current.serviceId,
          plan: input.current.planId,
          level: input.current.levelId,
          minutes: input.current.durationMinutes,
        })
    const proposedResolved = input.proposed.rateCents !== undefined && input.proposed.rateCents !== null
      ? { amountCents: input.proposed.rateCents }
      : subscriptionRate(input.setup, {
          service: input.proposed.serviceId ?? input.current.serviceId,
          plan: input.proposed.planId ?? input.current.planId,
          level: input.proposed.levelId ?? input.current.levelId,
          minutes: input.proposed.durationMinutes ?? input.current.durationMinutes,
        })
    if (!currentResolved || !proposedResolved) {
      return {
        oldRateCents: currentResolved?.amountCents ?? null,
        newRateCents: proposedResolved?.amountCents ?? null,
        verified: false,
        reason: 'Updated lesson duration, service, or level rate could not be verified from school onboarding.',
      }
    }
    return { oldRateCents: currentResolved.amountCents, newRateCents: proposedResolved.amountCents, verified: true }
  }

  const oldCents = input.current.rateCents ?? input.current.perLessonCents ?? null
  const newCents = input.proposed?.rateCents ?? input.proposed?.perLessonCents ?? null
  if (oldCents === null || newCents === null) {
    return { oldRateCents: oldCents, newRateCents: newCents, verified: false, reason: 'Price change requires a verified school catalogue rate before confirming.' }
  }
  return { oldRateCents: oldCents, newRateCents: newCents, verified: true }
}

function splitCreditOrRefund(
  reductionCents: number,
  invoice: InvoiceSnapshot | null | undefined,
  monetaryPolicy: MonetaryCreditPolicy,
  preferredPaidTreatment: 'refund' | 'credit' | 'review' = 'refund',
): {
  adjustmentKind: FinancialConsequence['adjustmentKind']
  waiveCents: number
  accountCreditCents: number
  refundReviewCents: number
  balanceDeltaCents: number
  requiresReview: boolean
  reviewReason?: string
  summary: string
} {
  if (reductionCents <= 0) {
    return {
      adjustmentKind: 'none',
      waiveCents: 0,
      accountCreditCents: 0,
      refundReviewCents: 0,
      balanceDeltaCents: 0,
      requiresReview: false,
      summary: 'No invoice adjustment is needed.',
    }
  }
  if (invoice?.hasPriorReturns) {
    return {
      adjustmentKind: 'staff_review',
      waiveCents: 0,
      accountCreditCents: 0,
      refundReviewCents: 0,
      balanceDeltaCents: 0,
      requiresReview: true,
      reviewReason: 'An earlier return exists on this invoice; owner review is required before adjusting or crediting.',
      summary: 'Earlier return on invoice — owner review required before any adjustment.',
    }
  }

  const unpaid = outstandingOf(invoice)
  const waiveCents = Math.min(reductionCents, unpaid)
  const overpaidReduction = Math.max(0, reductionCents - waiveCents)

  if (overpaidReduction === 0) {
    return {
      adjustmentKind: waiveCents === unpaid && unpaid > 0 ? 'invoice_waiver' : 'invoice_credit',
      waiveCents,
      accountCreditCents: 0,
      refundReviewCents: 0,
      balanceDeltaCents: -waiveCents,
      requiresReview: false,
      summary: `Reduces unpaid invoice balance by ${formatCentsUsd(waiveCents)} (from ${formatCentsUsd(unpaid)} to ${formatCentsUsd(unpaid - waiveCents)}).`,
    }
  }

  // Real payment processing is outsourced: never issue an automatic payout.
  // Monetary account credits are only applied when the school explicitly allows them.
  if (preferredPaidTreatment === 'credit' && monetaryPolicy === 'allow_monetary_credit') {
    return {
      adjustmentKind: 'account_credit',
      waiveCents,
      accountCreditCents: overpaidReduction,
      refundReviewCents: 0,
      balanceDeltaCents: -waiveCents,
      requiresReview: false,
      summary: waiveCents > 0
        ? `Waives ${formatCentsUsd(waiveCents)} unpaid balance and posts ${formatCentsUsd(overpaidReduction)} account credit for the paid portion.`
        : `Posts ${formatCentsUsd(overpaidReduction)} account credit for the already-paid amount.`,
    }
  }

  return {
    adjustmentKind: 'refund_review',
    waiveCents,
    accountCreditCents: 0,
    refundReviewCents: overpaidReduction,
    balanceDeltaCents: -waiveCents,
    requiresReview: true,
    reviewReason: `${formatCentsUsd(overpaidReduction)} was already paid; record the return externally because payment processing is handled outside Odeon.`,
    summary: waiveCents > 0
      ? `Waives ${formatCentsUsd(waiveCents)} unpaid balance and flags ${formatCentsUsd(overpaidReduction)} already paid for manual refund review.`
      : `Flags ${formatCentsUsd(overpaidReduction)} already paid for manual refund review (payment processing is external).`,
  }
}

/**
 * Evaluate the complete financial and makeup-credit consequences of any scheduling change
 * before confirmation. Pure and deterministic so routes, UI, and MCP tools share one rulebook.
 */
export function evaluateSchedulingConsequences(input: SchedulingConsequenceInput): SchedulingConsequencePreview {
  const reviewReasons: string[] = []
  let canConfirm = true
  const unpaidBefore = outstandingOf(input.invoice)
  const timely = input.hoursAhead === null ? null : input.hoursAhead >= input.policy.noticeHours
  const teacherOrSchoolFault = input.initiator === 'teacher' || input.initiator === 'school'

  let makeup: MakeupCreditConsequence = {
    action: 'preserve',
    delta: 0,
    availableBefore: input.credits.availableCount,
    availableAfter: input.credits.availableCount,
    bookedBefore: input.credits.bookedCount,
    bookedAfter: input.credits.bookedCount,
    noticeHours: input.policy.noticeHours,
    timely,
    expiryMonths: input.policy.expiryMonths,
    policySource: input.policy.policySource,
    summary: 'Makeup credit balance is unchanged.',
  }

  let financial: FinancialConsequence = {
    adjustmentKind: 'none',
    balanceDeltaCents: 0,
    additionalChargeCents: 0,
    waiveCents: 0,
    accountCreditCents: 0,
    refundReviewCents: 0,
    outstandingBeforeCents: unpaidBefore,
    outstandingAfterCents: unpaidBefore,
    subscriptionMigration: false,
    summary: `No invoice change. Outstanding balance remains ${formatCentsUsd(unpaidBefore)}.`,
  }

  // 1. Reversal
  if (input.kind === 'reversal') {
    const rev = input.reversal
    if (!rev) {
      canConfirm = false
      reviewReasons.push('Missing prior change record to reverse.')
    } else {
      if (rev.priorSeriesSuperseded) {
        canConfirm = false
        reviewReasons.push('Later calendar edits exist; reverse or reconcile the newer change first.')
      }
      if (rev.priorManualReturnRecorded) {
        canConfirm = false
        reviewReasons.push('A manual payment return was already recorded against this invoice; owner reconciliation required.')
      }
      if (rev.priorCreditId && rev.priorCreditStatus && rev.priorCreditStatus !== 'available') {
        canConfirm = false
        reviewReasons.push(`The makeup credit issued by this change is already ${rev.priorCreditStatus}; cancel or resolve the makeup first.`)
      }

      if (rev.priorCreditId && rev.priorCreditStatus === 'available') {
        makeup = {
          ...makeup,
          action: 'void_on_reversal',
          delta: -1,
          availableAfter: Math.max(0, input.credits.availableCount - 1),
          summary: 'Withdraws the unbooked makeup credit issued by the reversed cancellation.',
        }
      } else {
        makeup = { ...makeup, action: 'none', summary: 'No makeup credit changes on reversal.' }
      }

      const reverseDelta = -rev.priorAdjustmentCents
      const newOutstanding = Math.max(0, unpaidBefore + reverseDelta)
      financial = {
        adjustmentKind: rev.priorAdjustmentCents !== 0 || rev.priorAccountCreditCents !== 0 ? 'reversal' : 'none',
        balanceDeltaCents: reverseDelta,
        additionalChargeCents: reverseDelta > 0 ? reverseDelta : 0,
        waiveCents: reverseDelta < 0 ? Math.abs(reverseDelta) : 0,
        accountCreditCents: -rev.priorAccountCreditCents,
        refundReviewCents: 0,
        outstandingBeforeCents: unpaidBefore,
        outstandingAfterCents: newOutstanding,
        subscriptionMigration: false,
        summary: rev.priorAdjustmentCents !== 0 || rev.priorAccountCreditCents !== 0
          ? `Posts offsetting reversal (${formatCentsUsd(reverseDelta)}) so outstanding balance returns to ${formatCentsUsd(newOutstanding)}.`
          : 'No invoice adjustment to reverse.',
      }
    }
  }
  // 2. One-time or recurring rescheduling (same terms, or checking billing-period lesson-count shifts)
  else if (input.kind === 'reschedule_one_time' || input.kind === 'reschedule_recurring') {
    const durationChanged = input.proposed?.durationMinutes !== undefined && input.proposed.durationMinutes !== input.current.durationMinutes
    const serviceChanged = input.proposed?.serviceId !== undefined && input.proposed.serviceId !== input.current.serviceId
    const levelChanged = input.proposed?.levelId !== undefined && input.proposed.levelId !== input.current.levelId

    const pricingChanged = (input.proposed?.planId !== undefined && input.proposed.planId !== input.current.planId)
      || (input.proposed?.rateCents !== undefined && input.proposed.rateCents !== input.current.rateCents)
      || (input.proposed?.perLessonCents !== undefined && input.proposed.perLessonCents !== input.current.perLessonCents)
    if (durationChanged || serviceChanged || levelChanged || pricingChanged) {
      return evaluateSchedulingConsequences({ ...input, kind: 'change_terms' })
    }

    if (input.current.isBookedMakeup) {
      makeup = {
        ...makeup,
        action: 'preserve',
        summary: 'Keeps the existing makeup credit reserved on the new time without minting a second credit.',
      }
    } else {
      makeup = {
        ...makeup,
        action: 'preserve',
        summary: 'Rescheduling preserves the lesson and leaves makeup credits unchanged.',
      }
    }

    const lessonDelta = input.proposed?.billableLessonDelta ?? 0
    if (input.billingBasis === 'Per scheduled lesson' && lessonDelta !== 0) {
      const unitCents = input.current.perLessonCents ?? input.current.rateCents ?? null
      if (unitCents === null || unitCents <= 0) {
        canConfirm = false
        reviewReasons.push('Per-lesson rate is unavailable; verify pricing before shifting billable lesson count.')
      } else {
        const deltaCents = lessonDelta * unitCents
        if (deltaCents > 0) {
          financial = {
            adjustmentKind: 'supplemental_charge',
            balanceDeltaCents: deltaCents,
            additionalChargeCents: deltaCents,
            waiveCents: 0,
            accountCreditCents: 0,
            refundReviewCents: 0,
            outstandingBeforeCents: unpaidBefore,
            outstandingAfterCents: unpaidBefore + deltaCents,
            subscriptionMigration: false,
            summary: `Adds ${lessonDelta} billable lesson${Math.abs(lessonDelta) === 1 ? '' : 's'} in this billing cycle (+${formatCentsUsd(deltaCents)} invoice adjustment).`,
          }
        } else {
          const split = splitCreditOrRefund(Math.abs(deltaCents), input.invoice, input.policy.monetaryCreditPolicy, 'credit')
          if (split.requiresReview && split.reviewReason) reviewReasons.push(split.reviewReason)
          financial = {
            adjustmentKind: split.adjustmentKind,
            balanceDeltaCents: split.balanceDeltaCents,
            additionalChargeCents: 0,
            waiveCents: split.waiveCents,
            accountCreditCents: split.accountCreditCents,
            refundReviewCents: split.refundReviewCents,
            outstandingBeforeCents: unpaidBefore,
            outstandingAfterCents: Math.max(0, unpaidBefore + split.balanceDeltaCents),
            subscriptionMigration: false,
            summary: `Removes ${Math.abs(lessonDelta)} billable lesson${Math.abs(lessonDelta) === 1 ? '' : 's'} in this cycle. ${split.summary}`,
          }
        }
      }
    } else if (input.kind === 'reschedule_recurring' && input.proposed?.crossesBillingPeriod && input.billingBasis === 'Per scheduled lesson') {
      reviewReasons.push('Moving this lesson into a different billing period requires billing-cycle review.')
      financial = {
        ...financial,
        adjustmentKind: 'staff_review',
        summary: 'Crosses an already-invoiced billing period boundary — confirm billing cycle alignment.',
      }
    } else {
      financial = {
        ...financial,
        summary: input.kind === 'reschedule_recurring'
          ? `Recurring schedule shifts with no change to tuition (${formatCentsUsd(unpaidBefore)} outstanding).`
          : `The original billing date stays the same.`,
      }
    }
  }
  // 3. Lesson cancellation (early/late family, teacher cancellation, school cancellation, or booked makeup cancellation)
  else if (input.kind === 'cancel_lesson') {
    if (input.current.isBookedMakeup) {
      const creditExpiresAt = input.credits.expiresAt ? Date.parse(input.credits.expiresAt) : null
      const expiredAlready = creditExpiresAt !== null && Number.isFinite(creditExpiresAt) && creditExpiresAt <= Date.now()
      if (teacherOrSchoolFault) {
        if (expiredAlready) {
          reviewReasons.push('Original makeup credit expiry passed before teacher/school cancellation; staff should extend expiry so the family does not lose the lesson.')
          makeup = {
            ...makeup,
            action: 'return_available',
            delta: 1,
            availableAfter: input.credits.availableCount + 1,
            bookedAfter: Math.max(0, input.credits.bookedCount - 1),
            summary: `${input.initiator === 'teacher' ? 'Teacher' : 'School'} cancellation protects the family: returns the makeup credit (extension review flagged).`,
          }
        } else {
          makeup = {
            ...makeup,
            action: 'return_available',
            delta: 1,
            availableAfter: input.credits.availableCount + 1,
            bookedAfter: Math.max(0, input.credits.bookedCount - 1),
            summary: `${input.initiator === 'teacher' ? 'Teacher' : 'School'} cancellation returns the makeup credit to available regardless of notice.`,
          }
        }
      } else {
        const outcome = timely ? input.policy.timelyLessonOutcome : input.policy.lateLessonOutcome
        if (outcome === 'issue a makeup') {
          if (expiredAlready) {
            makeup = {
              ...makeup,
              action: 'return_expired',
              delta: 0,
              bookedAfter: Math.max(0, input.credits.bookedCount - 1),
              summary: 'Cancelled in time, but the original makeup credit has already expired.',
            }
          } else {
            makeup = {
              ...makeup,
              action: 'return_available',
              delta: 1,
              availableAfter: input.credits.availableCount + 1,
              bookedAfter: Math.max(0, input.credits.bookedCount - 1),
              summary: `Cancelled with at least ${input.policy.noticeHours} hours notice: returns 1 makeup credit to available.`,
            }
          }
        } else {
          makeup = {
            ...makeup,
            action: 'forfeit',
            delta: 0,
            bookedAfter: Math.max(0, input.credits.bookedCount - 1),
            summary: `Cancelled with less than ${input.policy.noticeHours} hours notice: makeup credit is forfeited.`,
          }
        }
      }
      financial = {
        ...financial,
        summary: `Cancelling a makeup booking does not alter tuition invoices (${formatCentsUsd(unpaidBefore)} outstanding).`,
      }
    } else {
      // Regular scheduled private lesson cancellation
      const issueCredit = teacherOrSchoolFault
        ? true
        : (timely ? input.policy.timelyLessonOutcome : input.policy.lateLessonOutcome) === 'issue a makeup'

      // Headliner rule: recurring lessons use lesson makeup credits only unless a school explicitly enables monetary credits on per-lesson plans.
      const useMonetaryWaiver = teacherOrSchoolFault
        && input.billingBasis === 'Per scheduled lesson'
        && input.policy.monetaryCreditPolicy === 'allow_monetary_credit'
        && (input.current.perLessonCents ?? input.current.rateCents ?? 0) > 0

      if (useMonetaryWaiver) {
        const perLesson = input.current.perLessonCents ?? input.current.rateCents ?? 0
        const split = splitCreditOrRefund(perLesson, input.invoice, input.policy.monetaryCreditPolicy, 'credit')
        if (split.requiresReview && split.reviewReason) reviewReasons.push(split.reviewReason)
        makeup = {
          ...makeup,
          action: 'none',
          summary: 'Monetary credit policy applied in place of a lesson makeup credit.',
        }
        financial = {
          adjustmentKind: split.adjustmentKind,
          balanceDeltaCents: split.balanceDeltaCents,
          additionalChargeCents: 0,
          waiveCents: split.waiveCents,
          accountCreditCents: split.accountCreditCents,
          refundReviewCents: split.refundReviewCents,
          outstandingBeforeCents: unpaidBefore,
          outstandingAfterCents: Math.max(0, unpaidBefore + split.balanceDeltaCents),
          subscriptionMigration: false,
          summary: `${input.initiator === 'teacher' ? 'Teacher' : 'School'} cancellation on per-lesson plan: ${split.summary}`,
        }
      } else if (issueCredit) {
        const expiryText = input.policy.expiryMonths > 0 ? `expires in ${input.policy.expiryMonths} months` : 'no expiration'
        makeup = {
          ...makeup,
          action: 'issue',
          delta: 1,
          availableAfter: input.credits.availableCount + 1,
          summary: teacherOrSchoolFault
            ? `${input.initiator === 'teacher' ? 'Teacher' : 'School'} cancellation always protects the family: issues 1 makeup credit (${expiryText}).`
            : `Cancelled with at least ${input.policy.noticeHours} hours notice: issues 1 makeup credit (${expiryText}).`,
        }
        financial = {
          ...financial,
          summary: `Tuition invoice is unchanged (${formatCentsUsd(unpaidBefore)} outstanding); lesson makeup credit covers the missed session.`,
        }
      } else {
        makeup = {
          ...makeup,
          action: 'none',
          delta: 0,
          summary: `Cancelled within ${input.policy.noticeHours} hours notice: no makeup credit issued under academy policy.`,
        }
        financial = {
          ...financial,
          summary: `Tuition invoice remains payable (${formatCentsUsd(unpaidBefore)} outstanding) under late cancellation policy.`,
        }
      }
    }
  }
  // 4. One-off service / studio / rehearsal booking cancellation (ODE-119)
  else if (input.kind === 'cancel_booking') {
    makeup = {
      ...makeup,
      action: 'none',
      summary: 'One-off service and room bookings do not issue lesson makeup credits.',
    }
    const invoice = input.invoice
    if (!invoice) {
      financial = { ...financial, summary: 'No invoice is linked to this booking.' }
    } else if (invoice.hasPriorReturns) {
      reviewReasons.push('An earlier manual return exists on this booking invoice; owner review is required.')
      financial = {
        ...financial,
        adjustmentKind: 'staff_review',
        summary: 'Earlier return recorded on this booking invoice — owner review required.',
      }
    } else {
      const totalBilled = Math.max(0, invoice.cents - invoice.credit)
      if (teacherOrSchoolFault) {
        const split = splitCreditOrRefund(totalBilled, invoice, input.policy.monetaryCreditPolicy, input.policy.bookingCancellation?.paidAction ?? 'refund')
        if (split.requiresReview && split.reviewReason) reviewReasons.push(split.reviewReason)
        financial = {
          adjustmentKind: split.adjustmentKind,
          balanceDeltaCents: split.balanceDeltaCents,
          additionalChargeCents: 0,
          waiveCents: split.waiveCents,
          accountCreditCents: split.accountCreditCents,
          refundReviewCents: split.refundReviewCents,
          outstandingBeforeCents: unpaidBefore,
          outstandingAfterCents: Math.max(0, unpaidBefore + split.balanceDeltaCents),
          subscriptionMigration: false,
          summary: `${input.initiator === 'teacher' ? 'Staff' : 'School'} cancellation waives this booking: ${split.summary}`,
        }
      } else {
        const cfg = input.policy.bookingCancellation
        if (!cfg || input.hoursAhead === null || input.hoursAhead <= 0) {
          reviewReasons.push('Booking cancellation policy or timing requires staff review.')
          financial = {
            ...financial,
            adjustmentKind: 'staff_review',
            summary: 'Booking cancellation outcome requires staff review.',
          }
        } else {
          const bookingTimely = input.hoursAhead >= cfg.noticeHours
          const action = bookingTimely ? cfg.timelyAction : cfg.lateAction
          if (action === 'retain') {
            financial = {
              ...financial,
              adjustmentKind: 'none',
              summary: `Retains booking charge under ${bookingTimely ? 'timely' : 'late'} policy (${formatCentsUsd(unpaidBefore)} remains due).`,
            }
          } else if (action === 'waive') {
            const split = splitCreditOrRefund(totalBilled, invoice, input.policy.monetaryCreditPolicy, cfg.paidAction)
            if (split.requiresReview && split.reviewReason) reviewReasons.push(split.reviewReason)
            financial = {
              adjustmentKind: split.adjustmentKind,
              balanceDeltaCents: split.balanceDeltaCents,
              additionalChargeCents: 0,
              waiveCents: split.waiveCents,
              accountCreditCents: split.accountCreditCents,
              refundReviewCents: split.refundReviewCents,
              outstandingBeforeCents: unpaidBefore,
              outstandingAfterCents: Math.max(0, unpaidBefore + split.balanceDeltaCents),
              subscriptionMigration: false,
              summary: split.summary,
            }
          } else {
            reviewReasons.push('Booking cancellation policy requires staff review.')
            financial = { ...financial, adjustmentKind: 'staff_review', summary: 'Booking cancellation outcome requires staff review.' }
          }
        }
      }
    }
  }
  // 5. Missed lesson (attendance: No-show vs Excused absence)
  else if (input.kind === 'missed_lesson') {
    const attendance = input.current.attendanceStatus
    if (input.current.isBookedMakeup) {
      makeup = {
        ...makeup,
        action: 'consume',
        delta: 0,
        bookedAfter: Math.max(0, input.credits.bookedCount - 1),
        summary: 'Marking a booked makeup lesson attended or missed consumes the credit; a makeup never issues a second makeup.',
      }
    } else if (attendance === 'Excused absence' && timely && input.policy.timelyLessonOutcome === 'issue a makeup') {
      makeup = {
        ...makeup,
        action: 'issue',
        delta: 1,
        availableAfter: input.credits.availableCount + 1,
        summary: `Excused absence with at least ${input.policy.noticeHours} hours notice: issues 1 makeup credit.`,
      }
    } else if ((attendance === 'No-show' || attendance === 'Excused absence') && input.policy.lateLessonOutcome === 'issue a makeup') {
      makeup = {
        ...makeup,
        action: 'issue',
        delta: 1,
        availableAfter: input.credits.availableCount + 1,
        summary: 'Academy policy issues 1 makeup credit for this missed lesson.',
      }
    } else {
      makeup = {
        ...makeup,
        action: 'none',
        delta: 0,
        summary: attendance === 'No-show'
          ? 'No-show: no makeup credit issued.'
          : `Excused absence within ${input.policy.noticeHours} hours notice: no makeup credit issued.`,
      }
    }
    financial = {
      ...financial,
      summary: `Original lesson stays in tuition (${formatCentsUsd(unpaidBefore)} outstanding).`,
    }
  }
  // 6. Changes to lesson duration, service, level, or pricing
  else if (input.kind === 'change_terms') {
    const resolved = resolveCatalogueDelta(input)
    const isMigration = input.scope === 'series_from_date' && input.billingBasis !== 'One-off booking'
    makeup = {
      ...makeup,
      action: 'preserve',
      summary: isMigration
        ? 'Subscription migration preserves existing makeup credits and does not count as a cancellation.'
        : 'Existing makeup credits are unchanged.',
    }

    if (!resolved.verified || resolved.oldRateCents === null || resolved.newRateCents === null) {
      canConfirm = false
      reviewReasons.push(resolved.reason || 'Rate could not be verified.')
      financial = {
        ...financial,
        adjustmentKind: 'staff_review',
        subscriptionMigration: isMigration,
        summary: resolved.reason || 'Verify the updated rate in school setup before confirming.',
      }
    } else {
      let periodDeltaCents = resolved.newRateCents - resolved.oldRateCents
      if (input.billingBasis === 'Per scheduled lesson') {
        const count = input.proposed?.affectedLessonsInPeriod ?? (input.scope === 'occurrence' ? 1 : 0)
        periodDeltaCents = (resolved.newRateCents - resolved.oldRateCents) * count
      } else if (input.billingBasis === 'Fixed amount' && input.proposed?.affectedLessonsInPeriod !== undefined && input.proposed?.totalLessonsInPeriod) {
        periodDeltaCents = Math.round((resolved.newRateCents - resolved.oldRateCents) * input.proposed.affectedLessonsInPeriod / input.proposed.totalLessonsInPeriod)
      }

      if (periodDeltaCents > 0) {
        financial = {
          adjustmentKind: 'supplemental_charge',
          balanceDeltaCents: periodDeltaCents,
          additionalChargeCents: periodDeltaCents,
          waiveCents: 0,
          accountCreditCents: 0,
          refundReviewCents: 0,
          outstandingBeforeCents: unpaidBefore,
          outstandingAfterCents: unpaidBefore + periodDeltaCents,
          subscriptionMigration: isMigration,
          summary: `Rate increases from ${formatCentsUsd(resolved.oldRateCents)} to ${formatCentsUsd(resolved.newRateCents)}: adds ${formatCentsUsd(periodDeltaCents)} invoice adjustment (new balance ${formatCentsUsd(unpaidBefore + periodDeltaCents)}).`,
        }
      } else if (periodDeltaCents < 0) {
        const split = splitCreditOrRefund(Math.abs(periodDeltaCents), input.invoice, input.policy.monetaryCreditPolicy, 'credit')
        if (split.requiresReview && split.reviewReason) reviewReasons.push(split.reviewReason)
        financial = {
          adjustmentKind: split.adjustmentKind,
          balanceDeltaCents: split.balanceDeltaCents,
          additionalChargeCents: 0,
          waiveCents: split.waiveCents,
          accountCreditCents: split.accountCreditCents,
          refundReviewCents: split.refundReviewCents,
          outstandingBeforeCents: unpaidBefore,
          outstandingAfterCents: Math.max(0, unpaidBefore + split.balanceDeltaCents),
          subscriptionMigration: isMigration,
          summary: `Rate decreases from ${formatCentsUsd(resolved.oldRateCents)} to ${formatCentsUsd(resolved.newRateCents)}: ${split.summary}`,
        }
      } else {
        financial = {
          ...financial,
          subscriptionMigration: isMigration,
          summary: `Same verified rate (${formatCentsUsd(resolved.newRateCents)}): no invoice adjustment needed.`,
        }
      }
    }
  }

  const requiresReview = reviewReasons.length > 0
  const headlines = [financial.summary, makeup.summary, ...reviewReasons]

  const fingerprintPayload = {
    version: 2,
    proposal: input,
    kind: input.kind,
    initiator: input.initiator,
    scope: input.scope,
    stateVersions: input.stateVersions,
    invoice: input.invoice ? { id: input.invoice.id, cents: input.invoice.cents, credit: input.invoice.credit, paid: input.invoice.paid, draft: input.invoice.draft } : null,
    credits: { availableCount: input.credits.availableCount, bookedCount: input.credits.bookedCount, id: input.credits.id ?? null, status: input.credits.status ?? null },
    makeup: { action: makeup.action, delta: makeup.delta, timely: makeup.timely, noticeHours: makeup.noticeHours },
    financial: {
      adjustmentKind: financial.adjustmentKind,
      balanceDeltaCents: financial.balanceDeltaCents,
      additionalChargeCents: financial.additionalChargeCents,
      waiveCents: financial.waiveCents,
      accountCreditCents: financial.accountCreditCents,
      refundReviewCents: financial.refundReviewCents,
      subscriptionMigration: financial.subscriptionMigration,
    },
    canConfirm,
  }
  const fingerprint = createHash('sha256').update(canonicalJson(fingerprintPayload)).digest('hex')

  return {
    kind: input.kind,
    initiator: input.initiator,
    scope: input.scope,
    canConfirm,
    requiresReview,
    reviewReasons,
    makeup,
    financial,
    headlines,
    fingerprint,
  }
}

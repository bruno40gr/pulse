export type BookingReview = 'checking' | 'unavailable' | 'unbilled' | 'linked' | { amount: number; paid: number }

export function readBookingReview(result: { enabled?: boolean; linked?: boolean; amount?: number; paid?: number } | null): BookingReview {
  if (result?.linked === true) {
    const { amount, paid } = result
    if (typeof amount === 'number' && Number.isSafeInteger(amount) && amount > 0 &&
        typeof paid === 'number' && Number.isSafeInteger(paid) && paid >= 0 && paid <= amount) return { amount, paid }
    return 'linked'
  }
  return result?.enabled === false || result?.linked === false ? 'unbilled' : 'unavailable'
}

export function bookingReviewLabel(review: BookingReview) {
  if (review === 'unbilled') return ''
  if (review === 'checking') return 'Checking invoice…'
  if (review === 'unavailable') return 'Couldn’t check the invoice. Reopen this booking to retry.'
  if (review === 'linked') return 'Invoiced. Ask the owner to review before cancelling.'
  const dollars = (value: number) => (value / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
  if (review.paid === review.amount) return dollars(review.paid) + ' paid'
  return (review.paid ? dollars(review.paid) + ' paid · ' : '') + dollars(review.amount - review.paid) + ' due'
}

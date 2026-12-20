import type { BillingAccount } from '../contact-billing'
import { applyContactBillingReview, createContactBillingReview } from './contact-billing-review'

type ReviewStorage = Pick<Storage, 'getItem' | 'setItem'>
type Scope = { tenant: string; account: string }
type StoredReview = { version: 1; scope: Scope; data: BillingAccount }

/** Explicitly injected fictional storage. Never used by an operational route.
 * Saved review records survive remount/reload; unfinished form drafts do not.
 * This is not a transactional multi-tab database or a production persistence layer.
 */
export function createBillingReviewStore(storage: ReviewStorage, scope: Scope) {
  if (!scope.tenant.trim() || !scope.account.trim()) throw Error('Choose a review tenant and account.')
  const key = JSON.stringify(['pulse:billing-review', 1, scope.tenant, scope.account])
  const read = (): BillingAccount => {
    const raw = storage.getItem(key)
    if (raw === null) return createContactBillingReview()
    let record: StoredReview
    try { record = JSON.parse(raw) } catch { throw Error('Saved billing review could not be loaded.') }
    if (!record || record.version !== 1 || record.scope?.tenant !== scope.tenant || record.scope?.account !== scope.account
      || !record.data || !Array.isArray(record.data.charges) || !Array.isArray(record.data.students)
      || !Array.isArray(record.data.holders) || !Array.isArray(record.data.paymentMethods)
      || !Array.isArray(record.data.arrangements) || !Array.isArray(record.data.transactions)) {
      throw Error('Saved billing review is incompatible. It has not been replaced.')
    }
    const defaults = createContactBillingReview()
    return { ...record.data, canAppendFields: true, manualPayments: true, payerContacts: defaults.payerContacts,
      arrangements: record.data.arrangements.map(item => {
        const seed = defaults.arrangements?.find(a => a.id === item.id && a.student === item.student && a.subscriptionId === item.subscriptionId)
        if (!seed || item.nextPayment) return item
        return { ...item, nextPayment: seed.nextPayment,
          nextInvoice: item.nextInvoice?.date === '2026-12-01' ? seed.nextInvoice : item.nextInvoice }
      }),
      products: record.data.products ?? defaults.products, orders: record.data.orders ?? [] }
  }
  return {
    read,
    save(action: Record<string, unknown>) {
      // Reread on every action, rather than overwriting with a stale mounted view.
      const next = applyContactBillingReview(read(), action)
      // Persist before reporting success. Storage errors leave the editor's draft intact.
      storage.setItem(key, JSON.stringify({ version: 1, scope, data: next } satisfies StoredReview))
      return next
    },
  }
}
import type { BookingInvoice } from './booking-invoice'
import { readAcademyWorkspaceResponse, type AcademyWorkspaceState } from './academy-workspace-storage'

// PostgreSQL JSONB and editor projections can reorder object keys. Array order
// remains meaningful, but property order must not trigger an implicit save.
function serialize(state: AcademyWorkspaceState) {
  return JSON.stringify(state, (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    : value)
}

/** One loaded account owns one queue. Disposing never cancels a committed write. */
export function createAcademyWorkspaceWriter(options: {
  tenant: string
  revision: number
  state: AcademyWorkspaceState
  prepareState?: (state: AcademyWorkspaceState) => AcademyWorkspaceState
  onSaved?: (state: AcademyWorkspaceState) => void
  request: typeof fetch
  onStatus: (status: string) => void
  onError: (error: Error, retryable: boolean) => void
}) {
  let revision = options.revision
  let saved = serialize(options.state)
  let pending: string | null = null
  let saving = false
  let stopped = false
  const confirmations = new Set<(saved: boolean) => void>()
  const confirm = (success: boolean) => { for (const resolve of confirmations) resolve(success); confirmations.clear() }
  // Native browser fetch requires Window/undefined as its receiver, not options.
  const request = options.request
  async function flush(invoice?: BookingInvoice) {
    if (saving || stopped) return
    saving = true
    let retryable = false
    let success = true
    try {
      while (pending !== null && !stopped) {
        const bookingInvoice = invoice
        invoice = undefined
        const queued = pending
        pending = null
        const serialized = options.prepareState ? JSON.stringify(options.prepareState(JSON.parse(queued))) : queued
        const fingerprint = serialize(JSON.parse(serialized))
        if (fingerprint === saved && !bookingInvoice) continue
        options.onStatus('Saving school changes…')
        const response = await request(`/api/academy/workspace${options.tenant ? `?tenant=${encodeURIComponent(options.tenant)}` : ''}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision, state: JSON.parse(serialized), bookingInvoice }),
        })
        // A validation rejection has not committed. Network failures, conflicts,
        // permissions and malformed acknowledgements remain fail-closed.
        retryable = response.status === 422
        const result = await readAcademyWorkspaceResponse(response, revision + 1)
        retryable = false
        if (stopped) return
        revision = result.revision
        saved = fingerprint
        options.onSaved?.(JSON.parse(serialized))
        options.onStatus('Saved to school account')
      }
    } catch (cause) {
      if (stopped) return
      success = false
      stopped = !retryable
      pending = null
      options.onStatus('Not saved')
      options.onError(cause instanceof Error ? cause : new Error('School changes could not be saved.'), retryable)
    } finally { saving = false; confirm(success && !stopped) }
  }
  return {
    enqueue(state: AcademyWorkspaceState) {
      if (stopped) return Promise.resolve()
      // Snapshot at enqueue time; later edits cannot mutate an in-flight payload.
      pending = JSON.stringify(state)
      return flush()
    },
    // Explicit editor saves must wait for the entire serialized queue, unlike
    // background enqueue calls that may only replace a pending snapshot.
    save(state: AcademyWorkspaceState, invoice?: BookingInvoice): Promise<boolean> {
      // A billing instruction must travel with exactly one explicit save, never a queued autosave.
      if (stopped || (invoice && saving)) return Promise.resolve(false)
      const confirmed = new Promise<boolean>(resolve => confirmations.add(resolve))
      pending = JSON.stringify(state)
      void flush(invoice)
      return confirmed
    },
    dispose() { stopped = true; pending = null; confirm(false) },
  }
}
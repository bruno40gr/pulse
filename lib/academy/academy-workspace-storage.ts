import type { SetupRecord } from '@/components/academy/content-studio-prototype/school-setup/setup-content'
import type { FamilyPreviewData } from './academy-family-preview'
import type { MakeupPreviewState } from './academy-makeup-preview'
import { readCatalogueSettings } from './academy-catalogue-settings'

export const academyWorkspaceKey = 'odeon:app-sample:v2'
export class AcademyWorkspaceConflict extends Error {
  constructor() { super('Another staff member changed this school. Reload before making further changes.') }
}
/** Missing preview routes and sign-in redirects return HTML, not API JSON. */
export async function readAcademyWorkspaceResponse(response: Response, expectedRevision?: number): Promise<{ state?: AcademyWorkspaceState; revision: number; error?: string }> {
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(response.status === 404
      ? 'Shared school storage is not available on this preview. Open the sample calendar to use your saved browser workspace.'
      : 'School storage returned a page instead of data. You may need to sign in again or use the sample calendar.')
  }
  let result
  try { result = await response.json() } catch { throw new Error('School storage returned invalid data. Your saved browser workspace has not been cleared.') }
  if (!response.ok) throw new Error(typeof result?.error === 'string' ? result.error : 'School storage is unavailable. Your changes have not been saved to the school account.')
  if (!result || !Number.isSafeInteger(result.revision) || result.revision < 0) throw new Error('School storage returned an invalid revision. No changes have been written.')
  if (expectedRevision !== undefined && result.revision !== expectedRevision) throw new Error('School changes could not be saved.')
  return result
}
export type AcademyWorkspaceState = { snapshot: { data: FamilyPreviewData; makeups: MakeupPreviewState }; setup: Record<string, SetupRecord[]> }
export function validAcademyWorkspace(value: unknown): value is AcademyWorkspaceState {
  if (!value || typeof value !== 'object') return false
  const state = value as AcademyWorkspaceState
  if (!Boolean(state.snapshot?.data && Array.isArray(state.snapshot.data.students) && Array.isArray(state.snapshot.data.accounts) && Array.isArray(state.snapshot.data.lessons) && state.snapshot.makeups && state.setup && ['teachers', 'locations', 'services', 'policies'].every(key => Array.isArray(state.setup[key])))) return false
  try { readCatalogueSettings(state.setup) } catch { return false }
  return true
}

/** Migrate the old tab-scoped sandbox without silently overwriting a durable copy. */
export function loadLocalAcademyWorkspace(local: Storage, session: Storage): AcademyWorkspaceState | null {
  const durable = local.getItem(academyWorkspaceKey)
  const saved = durable === null ? session.getItem(academyWorkspaceKey) : durable
  // Presence, not truthiness, decides authority. An empty durable value is corrupt,
  // not permission to restore an older session copy or initialize sample records.
  if (saved === null) return null
  const parsed: unknown = JSON.parse(saved)
  if (!validAcademyWorkspace(parsed)) throw new Error('The saved school workspace is invalid. It has not been overwritten.')
  if (durable === null) {
    local.setItem(academyWorkspaceKey, saved)
    // Once durable storage succeeds it is authoritative. Cleanup is optional;
    // denied session removal must not turn a successful migration into a load error.
    try { session.removeItem(academyWorkspaceKey) } catch { /* Durable copy wins on subsequent loads. */ }
  }
  return parsed
}

export function saveLocalAcademyWorkspace(local: Storage, state: AcademyWorkspaceState, expected?: string | null) {
  if (!validAcademyWorkspace(state)) throw new Error('The school workspace cannot be saved.')
  const serialized = JSON.stringify(state)
  // Detect a stale tab before writing. localStorage has no atomic compare-and-swap;
  // this is not a lock against two simultaneous read/check/write operations.
  if (expected !== undefined) {
    const current = local.getItem(academyWorkspaceKey)
    if (current !== expected && current !== serialized) throw new AcademyWorkspaceConflict()
  }
  local.setItem(academyWorkspaceKey, serialized)
  return serialized
}
/**
 * SMS drafts kept in this browser only.
 *
 * The inbox already shows a "You have a message in draft" notice with Continue and Discard;
 * the draft itself lived in component state, so a reload or a navigation threw it away. These
 * helpers persist the two shapes that already exist: a body per conversation thread, and one
 * unfinished new message with its recipients. Nothing is sent, nothing leaves the browser, and
 * a draft is removed as soon as the message is sent or discarded.
 */
export type StoredComposeDraft = { id: string; ids: string[]; body: string }

const MAX_BODY = 4000
const MAX_DRAFTS = 50
const KEY_PREFIX = 'pulse-sms-drafts-v1'

type StorageLike = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }

export function inboxDraftKey(tenantId: string) {
  return `${KEY_PREFIX}:${tenantId}`
}

function trimmedDrafts(drafts: Record<string, string>) {
  return Object.entries(drafts)
    .filter(([, body]) => typeof body === 'string' && body.trim())
    .map(([id, body]) => [id, body.slice(0, MAX_BODY)] as const)
    .slice(-MAX_DRAFTS)
}

/** A corrupt or older value must never break the inbox, so it degrades to no drafts. */
function parse<T>(raw: string | null): T | null {
  if (!raw) return null
  try { return JSON.parse(raw) as T } catch { return null }
}

export function readSmsDrafts(storage: StorageLike | null, tenantId: string): Record<string, string> {
  if (!storage) return {}
  const stored = parse<{ bodies?: unknown }>(storage.getItem(inboxDraftKey(tenantId)))
  const bodies = stored?.bodies
  if (!bodies || typeof bodies !== 'object' || Array.isArray(bodies)) return {}
  const out: Record<string, string> = {}
  for (const [id, body] of Object.entries(bodies as Record<string, unknown>)) {
    if (typeof body === 'string' && body.trim()) out[id] = body.slice(0, MAX_BODY)
  }
  return out
}

export function readComposeDraft(storage: StorageLike | null, tenantId: string): StoredComposeDraft | null {
  if (!storage) return null
  const stored = parse<{ compose?: unknown }>(storage.getItem(inboxDraftKey(tenantId)))
  const compose = stored?.compose
  if (!compose || typeof compose !== 'object') return null
  const candidate = compose as { id?: unknown; ids?: unknown; body?: unknown }
  if (typeof candidate.id !== 'string' || !candidate.id || !Array.isArray(candidate.ids)) return null
  const ids = candidate.ids.filter((id): id is string => typeof id === 'string' && Boolean(id))
  const body = typeof candidate.body === 'string' ? candidate.body.slice(0, MAX_BODY) : ''
  if (!ids.length || !body.trim()) return null
  return { id: candidate.id, ids, body }
}

export function writeSmsDrafts(storage: StorageLike | null, tenantId: string, drafts: Record<string, string>, compose: StoredComposeDraft | null) {
  if (!storage) return
  const bodies = Object.fromEntries(trimmedDrafts(drafts))
  const keepCompose = compose && compose.ids.length && compose.body.trim()
    ? { id: compose.id, ids: compose.ids, body: compose.body.slice(0, MAX_BODY) }
    : null
  if (!Object.keys(bodies).length && !keepCompose) {
    storage.removeItem(inboxDraftKey(tenantId))
    return
  }
  storage.setItem(inboxDraftKey(tenantId), JSON.stringify({ bodies, compose: keepCompose }))
}

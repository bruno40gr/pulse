/* eslint-disable @typescript-eslint/no-require-imports -- Offline unit checks. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')

const { inboxDraftKey, readComposeDraft, readSmsDrafts, writeSmsDrafts } = createHarness().load('lib/inbox-drafts.ts')
const source = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

function memoryStorage() {
  const map = new Map()
  return {
    map,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: key => { map.delete(key) },
  }
}

test('an SMS draft comes back after a reload and goes away when cleared', () => {
  const storage = memoryStorage()
  writeSmsDrafts(storage, HEAD, { 'thread-1': 'Hi Sarah, quick note about Thursday' }, null)
  assert.deepEqual({ ...readSmsDrafts(storage, HEAD) }, { 'thread-1': 'Hi Sarah, quick note about Thursday' })
  // Sending or discarding empties the map, and the stored value is removed entirely.
  writeSmsDrafts(storage, HEAD, {}, null)
  assert.deepEqual({ ...readSmsDrafts(storage, HEAD) }, {})
  assert.equal(storage.getItem(inboxDraftKey(HEAD)), null)
})

test('an unfinished new message keeps its recipients as well as its words', () => {
  const storage = memoryStorage()
  const compose = { id: 'new-sms-1', ids: ['person-a', 'person-b'], body: 'Rehearsal moved to six.' }
  writeSmsDrafts(storage, HEAD, {}, compose)
  const got = readComposeDraft(storage, HEAD)
  assert.deepEqual(got && { id: got.id, ids: [...got.ids], body: got.body }, compose)
  writeSmsDrafts(storage, HEAD, {}, { ...compose, body: '   ' })
  assert.equal(readComposeDraft(storage, HEAD), null)
})

test('blank drafts are not stored, and drafts are kept per school', () => {
  const storage = memoryStorage()
  writeSmsDrafts(storage, HEAD, { 'thread-1': '   ', 'thread-2': 'Keep me' }, null)
  assert.deepEqual([...Object.keys(readSmsDrafts(storage, HEAD))], ['thread-2'])
  assert.deepEqual({ ...readSmsDrafts(storage, 'other-tenant') }, {})
})

test('a corrupt or foreign stored value degrades to no drafts instead of throwing', () => {
  const storage = memoryStorage()
  storage.setItem(inboxDraftKey(HEAD), 'not json at all')
  assert.deepEqual({ ...readSmsDrafts(storage, HEAD) }, {})
  assert.equal(readComposeDraft(storage, HEAD), null)
  storage.setItem(inboxDraftKey(HEAD), JSON.stringify({ bodies: ['nope'], compose: { id: '', ids: [], body: '' } }))
  assert.deepEqual({ ...readSmsDrafts(storage, HEAD) }, {})
  assert.equal(readComposeDraft(storage, HEAD), null)
  assert.deepEqual({ ...readSmsDrafts(null, HEAD) }, {})
})

test('the inbox restores and saves those drafts in the browser', () => {
  const inbox = source('components/inbox/Conversations.tsx')
  assert.match(inbox, /if \(embedded \|\| !tenantId\) return\s+const stored = readSmsDrafts/)
  assert.match(inbox, /if \(embedded \|\| !tenantId \|\| restoredDraftTenant !== tenantId\) return/)
  assert.match(inbox, /readSmsDrafts\(draftStorage, tenantId\)/)
  assert.match(inbox, /readComposeDraft\(draftStorage, tenantId\)/)
  assert.match(inbox, /writeSmsDrafts\(draftStorage, tenantId, smsDrafts, newSms as StoredComposeDraft \| null\)/)
  assert.match(inbox, /rows=\{tableRows\}/)
  assert.match(inbox, /<FilePenLine/)
  assert.match(inbox, /<strong>Draft<\/strong>/)
  assert.match(inbox, /Continue draft for/)
  assert.match(inbox, /label: 'Discard draft'/)
  assert.doesNotMatch(inbox, /You have a message in draft/)
})

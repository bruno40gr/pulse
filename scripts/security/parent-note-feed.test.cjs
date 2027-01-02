const test = require('node:test')
const assert = require('node:assert/strict')
const load = file => {
  if (process.features.typescript) return require('../../' + file)
  return require('./synthetic-harness.cjs').createHarness().load(file)
}
const { parentNoteEntries, parentNoteThreads, unreadParentNoteCount } = load('lib/academy/parent-note-feed.ts')
const { validatedNoteAttachments } = load('lib/note-links.ts')
const note = (id, extra = {}) => ({ id, text: id, timestamp: '2027-01-01T09:00:00Z', audience: 'family', actor_name: 'Teacher', ...extra })
const child = (id, notes) => ({ id, notes })

test('feed only contains authorized shared notes and does not mix sibling threads', () => {
  const students = [child('one', [note('root', { read_at: null }), note('reply', { reply_to: 'root', actor_id: 'holder', read_at: null }), note('internal', { audience: 'internal' }), note('unknown', { audience: undefined })]),
    child('two', [note('orphan', { reply_to: 'root' }), note('other', { read_at: null })])]
  const entries = parentNoteEntries(students, { 'not-in-family:notes': [note('private')] }, true)
  assert.equal(entries.length, 4)
  const threads = parentNoteThreads(entries)
  assert.equal(threads.length, 2)
  assert.equal(threads.find(thread => thread.note.id === 'root').replies.length, 1)
  assert.equal(threads.find(thread => thread.note.id === 'other').replies.length, 0)
  assert.equal(unreadParentNoteCount(entries, 'holder'), 2)
})
test('preview combines saved shared notes without duplicate IDs', () => {
  const entries = parentNoteEntries([child('one', [note('a'), note('b')])], { 'one:notes': [note('a'), note('c'), note('internal', { audience: 'internal' })] }, false)
  assert.deepEqual(entries.map(entry => entry.note.id), ['a', 'c', 'b'])
})
test('attachment validation rejects unsafe protocols and excessive links', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'https://user:password@example.com']) assert.equal(validatedNoteAttachments([{url}]), null)
  assert.equal(validatedNoteAttachments(Array.from({length:9},()=>({url:'https://example.com'}))), null)
  assert.deepEqual(validatedNoteAttachments([{url:'https://youtu.be/12345678901',kind:'pdf'}]), [{url:'https://youtu.be/12345678901',kind:'youtube'}])
})

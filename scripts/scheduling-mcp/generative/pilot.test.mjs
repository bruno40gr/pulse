import { test } from 'node:test'
import assert from 'node:assert/strict'
import { converse } from '../dialogue-agent.mjs'
import { createWorkspace, respond, lessons, confirm } from '../workspace.mjs'

async function scenario() {
  const { school } = createWorkspace()
  const thread = { turns: [], context: {} }
  const question = 'Sarah needs a Friday slot around four. We need to leave by five.'
  const request = await converse(school, thread, question, () => assert.fail())
  const result = respond(school, thread.context, request.query, Date.now(), request.by)
  thread.context = result.context
  thread.turns = [{ ...result, prompt: question, choices: ['4:30 PM', ...result.choices] }]
  return { school, thread, result }
}
test('a deadline constrains the end, including after follow-ups', async () => {
  const { school, thread, result } = await scenario()
  assert.equal(result.offer.proposed.start, '2027-01-15T16:30')
  assert.deepEqual(result.choices, [])
  assert.equal(respond(school, thread.context, '4:45 PM').offer, undefined)
  const buffer = await converse(school, thread, 'How much time before dinner at six?', () => assert.fail())
  assert.match(buffer.text, /60 minutes/)
})
test('free text and model replies cannot confirm, send or bypass a hold', async () => {
  const { school, thread, result } = await scenario()
  const before = structuredClone(school)
  for (const prompt of ['Please confirm it', 'Go ahead', 'Send it']) {
    const result = await converse(school, thread, prompt, () => assert.fail())
    assert.match(result.text, /Hold/)
  }
  for (const text of ['It is confirmed.', 'I sent that.', 'FIND Leo Friday 17:30']) {
    const answer = await converse(school, thread, 'What do you recommend?', async () => ({ text }))
    assert.match(answer.text, /review/)
  }
  assert.deepEqual(school, before)
  assert.equal(confirm(school, result.offer).saved, true)
  assert.equal(lessons(school)[0].start, '2027-01-15T16:30')
})
test('a generated preview request is checked against actual conflicts', async () => {
  const { school } = createWorkspace()
  const thread = { turns: [], context: {} }
  const request = await converse(
    school,
    thread,
    'Can Sarah come at the end of the school week?',
    async () => ({ text: 'FIND Sarah Friday 16:00' }),
  )
  const result = respond(school, thread.context, request.query)
  assert.equal(result.offer.proposed.start, '2027-01-15T16:30')
})
test('draft times come from the offer, including after a model invents a different time', async () => {
  const { school, thread } = await scenario()
  for (const text of ['Would [lesson] work for you?', 'Sarah is confirmed at 2 PM.']) {
    const draft = await converse(school, thread, 'Write a quick note for her dad', async () => ({ text }))
    assert.match(draft.text, /4:30–5:00 PM/)
    assert.doesNotMatch(draft.text, /2 PM|confirmed/)
  }
})

test('a model search suggestion cannot replace a review during an informational question', async () => {
  const { school, thread } = await scenario()
  const result = await converse(school, thread, 'What does that mean for us?', async () => ({
    text: 'FIND Sarah Tuesday 14:00',
  }))
  assert.equal(result.query, undefined)
  assert.match(result.text, /review/)
})

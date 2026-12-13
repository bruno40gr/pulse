/* eslint-disable @typescript-eslint/no-require-imports -- Pure video draft and refinement fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const load = () => createHarness().load('lib/video-studio.ts')

test('footage links accept Drive files/folders and hosted clips while rejecting unsafe or unsupported links', () => {
  const { videoLink, inspirationUrl } = load()
  for (const [url, kind] of [
    ['https://drive.google.com/drive/folders/folder123', 'drive-folder'],
    ['https://drive.google.com/drive/u/0/folders/folder123?usp=sharing', 'drive-folder'],
    ['https://drive.google.com/file/d/video123/view', 'drive-file'],
    ['https://drive.google.com/open?id=video123', 'drive-file'],
    ['https://media.example.test/rehearsal.mp4?signature=private', 'video'],
  ]) assert.equal(videoLink(url).kind, kind)
  for (const url of ['javascript:alert(1)', 'file:///Users/Bruno/video.mov', 'http://media.test/movie.mp4',
    'https://user:password@media.test/clip.mp4', 'https://drive.google.com.evil.test/file/d/video/view', 'https://drive.google.com/drive/my-drive']) assert.equal(videoLink(url), null)
  assert.equal(inspirationUrl('javascript:alert(1)'), null)
  assert.equal(inspirationUrl('https://www.youtube.com/watch?v=example'), 'https://www.youtube.com/watch?v=example')
})

test('video draft settings, footage links and instructions survive browser persistence by value', () => {
  const { newVideoSession, parseVideoSession, videoNeedsRender, videoBriefKey, videoBriefErrors } = load()
  const session = newVideoSession()
  session.brief.name = 'Rehearsal highlights'
  session.brief.direction = 'Open with the drummer'
  session.brief.sources.push({ id: 'source-1', kind: 'drive-folder', name: 'Headliner videos', url: 'https://drive.google.com/drive/folders/folder123' })
  session.brief.inspiration.push({ url: 'https://www.youtube.com/watch?v=example', notes: 'Fast opening, calm ending' })
  assert.deepEqual(Array.from(videoBriefErrors(session.brief)), [])
  const reopened = parseVideoSession(JSON.parse(JSON.stringify(session)))
  assert.equal(videoBriefKey(reopened.brief), videoBriefKey(session.brief))
  assert.equal(reopened.brief.direction, 'Open with the drummer')
  assert.equal(videoNeedsRender(reopened), true)
  assert.equal(parseVideoSession({ ...session, brief: { ...session.brief, sources: [{ ...session.brief.sources[0], url: 'javascript:alert(1)' }] } }), null)
  assert.equal(parseVideoSession({ ...session, brief: { ...session.brief, sources: [null] } }), null)
})

test('a rendered video becomes pending when its content changes and approval cannot survive stale storage', () => {
  const { newVideoSession, parseVideoSession, videoNeedsRender } = load()
  const session = newVideoSession()
  session.cut = { id: 'cut-1', src: 'https://media.example.test/cut.mp4', width: 1080, height: 1920, duration: 30 }
  session.renderedBrief = structuredClone(session.brief)
  session.approved = true
  assert.equal(videoNeedsRender(session), false)
  // jsonb/storage key order must not manufacture a change.
  session.renderedBrief = Object.fromEntries(Object.entries(session.renderedBrief).reverse())
  assert.equal(videoNeedsRender(session), false)
  session.brief.headline = 'New headline'
  assert.equal(videoNeedsRender(session), true)
  assert.equal(parseVideoSession(session).approved, false)
  assert.equal(parseVideoSession({ ...session, cut: { ...session.cut, src: 'file:///private/video.mov' } }), null)
})

test('refinement presets produce explicit video instructions without changing the source draft', () => {
  const { videoRefinementInstructions, newVideoSession } = load()
  const session = newVideoSession(), before = JSON.stringify(session)
  const instructions = videoRefinementInstructions({ pace: 'faster', focus: 'performance', captions: 'key-lines', audio: 'original', notes: 'End on the singer.' })
  for (const phrase of ['shorter shots', 'musical performances', 'key lines', 'original recorded audio', 'End on the singer']) assert.ok(instructions.includes(phrase))
  assert.equal(JSON.stringify(session), before)
})


test('pending refinement instructions survive a draft save and prevent approval from being restored', () => {
  const { newVideoSession, parseVideoSession } = load()
  const session = newVideoSession()
  session.cut = { id: 'cut', src: 'https://media.example.test/cut.mp4', width: 1080, height: 1920, duration: 30 }
  session.renderedBrief = structuredClone(session.brief)
  session.pendingRefinement = { pace: 'faster', notes: 'Keep the ending' }
  session.approved = true
  const reopened = parseVideoSession(JSON.parse(JSON.stringify(session)))
  assert.equal(reopened.pendingRefinement.pace, 'faster')
  assert.equal(reopened.pendingRefinement.notes, 'Keep the ending')
  assert.equal(reopened.approved, false)
  assert.equal(parseVideoSession({ ...session, pendingRefinement: { pace: 'unknown', notes: '' } }), null)
})

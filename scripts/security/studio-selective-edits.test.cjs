/* eslint-disable @typescript-eslint/no-require-imports -- Isolated image editing fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { selection, recolorRegion, copyColors, replaceCopy } = createHarness().load('lib/studio-selective-edits.ts')

function field(width, height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) }
}
test('color changes stop at a boundary even if the opposite side is the same color', () => {
  const image = field(7, 5)
  for (let i = 3; i < 35; i += 7) image.data[i * 4] = 0
  image.data[0] = 246
  const before = image.data.slice()
  assert.equal(recolorRegion(image, { x: 1, y: 1 }, '#556677'), 15)
  assert.deepEqual([...image.data.slice(0, 4)], [76, 102, 119, 255])
  for (let row = 0; row < 5; row++) {
    const start = (row * 7 + 3) * 4
    assert.deepEqual(image.data.slice(start, start + 16), before.slice(start, start + 16))
  }
})
test('copy sampling finds the ink inside the selection and rejects mixed edges', () => {
  const image = field(20, 20)
  for (let i = 5; i < 15; i++) image.data.set([50, 20, 10, 255], 4 * (200 + i))
  assert.equal(copyColors(image).ink, '#32140A')
  assert.equal(copyColors(image).background, '#FFFFFF')
  image.data.fill(0, 0, 80)
  assert.throws(() => copyColors(image), /plain background/)
})
test('reverse drags select the same pixels and excessive copy never paints over the original', () => {
  const a = { x: 10, y: 10 }, b = { x: 39, y: 49 }
  assert.deepEqual(selection(a,b), selection(b,a))
  const box = selection(a,b)
  assert.equal(box.width, 30)
  let painted = false
  const ctx = { getImageData: () => field(30,40), save() {}, restore() {}, rect() {}, clip() {}, beginPath() {},
    measureText: () => ({ width: 1000 }), fillRect: () => { painted = true } }
  assert.throws(() => replaceCopy(ctx, box, 'Far too long', 'Arial', 700, 'center'), /Shorten/)
  assert.equal(painted, false)
})

test('copy, caption, logo and restore stay scoped to the selected version', () => {
  const h = createHarness()
  const { applyEdits } = h.load('lib/studio-edit-session.ts')
  const { newPrototypeBrief } = h.load('lib/studio-image-prototype.ts')
  const brief = { ...newPrototypeBrief(), headline: 'Open house', supportingText: 'This Friday' }
  const source = { brief, width: 1080, height: 1350, dataUrl: 'original', master: '/master' }
  const copy = { kind: 'copy', field: 'headline', text: 'Open studio' }
  const canvas = { toDataURL: () => 'data:image/png;base64,fixture' }
  const first = applyEdits(source, [copy], canvas)
  const second = applyEdits(first, [copy, { kind: 'logo', size: 'off' }], canvas)
  assert.equal(second.brief.includeLogo, false)
  assert.equal(first.brief.includeLogo, true)
  assert.equal(second.brief.headline, 'Open studio')
  assert.equal(second.brief.supportingText, 'This Friday')
  assert.equal(second.master, source.master)
  assert.equal(second.original, source)
  assert.equal(second.original.brief.headline, 'Open house')
  assert.equal(applyEdits(second, [], canvas), source)
  assert.throws(() => applyEdits(source, [copy], { toDataURL: () => 'data:,' }), /original size/)
})

test('replacement preserves the other collage slots and the original photo for restore', () => {
  const { editedBrief } = createHarness().load('lib/studio-edit-session.ts')
  const brief = { photos: [{ id: 'guitar' }, { id: 'piano' }] }
  const replacement = { id: 'drums' }
  const result = editedBrief(brief, [{ kind: 'photo', photo: replacement, index: 1 }])
  assert.equal(result.photos[0], brief.photos[0])
  assert.equal(result.photos[1], replacement)
  assert.equal(brief.photos[1].id, 'piano')
})

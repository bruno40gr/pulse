/* eslint-disable @typescript-eslint/no-require-imports -- Isolated artwork fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

test('the generated master must leave the logo rectangle empty and carry no stray mark', async () => {
  const sharp = require('sharp')
  const harness = createHarness()
  harness.setScenario({ fixtures: {}, env: {} })
  const { logoArea } = harness.load('lib/logo-area.ts')
  const { logoAreaLimits, logoAreaStructure, strayMarks } = harness.load('lib/artwork-composition.ts')
  const format = { width: 1170, height: 780 }
  const area = logoArea(format)
  const field = await sharp({ create: { width: format.width, height: format.height, channels: 3, background: '#FBF4EB' } }).png().toBuffer()
  // A clean master: the reserved rectangle is an empty field and nothing sits on the top edge.
  const empty = await logoAreaStructure(field, area)
  assert.ok(empty.edges < logoAreaLimits.edges && empty.stdev < logoAreaLimits.stdev)
  assert.equal((await strayMarks(field, 78)).count, 0)
  // A headline pushed into the rectangle is caught.
  const headline = Buffer.from(`<svg width="${area.width}" height="${area.height}"><rect width="100%" height="100%" fill="#FBF4EB"/><text x="6" y="60" font-family="Helvetica" font-size="46" fill="#1E120E">REHEARSAL</text></svg>`)
  const overlapping = await sharp(field).composite([{ input: headline, left: area.x, top: area.y }]).png().toBuffer()
  assert.ok((await logoAreaStructure(overlapping, area)).edges > logoAreaLimits.edges)
  // A photo behind the rectangle is caught, because the logo needs a clean field.
  const photoBehind = await sharp(field).composite([{ input: { create: { width: area.width, height: area.height, channels: 3, background: '#3A6EA5' } }, left: area.x, top: area.y }]).png().toBuffer()
  // A flat colour panel of any shade is acceptable: the logo variant follows its contrast.
  assert.ok((await logoAreaStructure(photoBehind, area)).stdev < logoAreaLimits.stdev)
  const textured = Buffer.alloc(area.width * area.height * 3)
  for (let index = 0; index < textured.length; index += 3) { const value = 40 + ((index * 53) % 170); textured[index] = value; textured[index + 1] = value; textured[index + 2] = value }
  const busy = await sharp(field).composite([{ input: textured, raw: { width: area.width, height: area.height, channels: 3 }, left: area.x, top: area.y }]).png().toBuffer()
  assert.ok((await logoAreaStructure(busy, area)).stdev > logoAreaLimits.stdev)
  // A small isolated mark along the top edge, like a half-drawn logo, is caught.
  const stray = await sharp(field).composite([{ input: { create: { width: 60, height: 40, channels: 3, background: '#E20234' } }, left: 400, top: 0 }]).png().toBuffer()
  assert.ok((await strayMarks(stray, 78)).count > 0)
  // A textured photo along the top edge is detail, not a stray mark.
  const noise = Buffer.alloc(1170 * 300 * 3)
  for (let index = 0; index < noise.length; index += 3) { const value = 60 + ((index * 37) % 120); noise[index] = value; noise[index + 1] = value; noise[index + 2] = value }
  const texture = await sharp(field).composite([{ input: noise, raw: { width: 1170, height: 300, channels: 3 }, left: 0, top: 0 }]).png().toBuffer()
  assert.equal((await strayMarks(texture, 78)).count, 0)
  // A photo that reaches the top edge is part of the design, not a stray mark.
  const photo = await sharp(field).composite([{ input: { create: { width: format.width, height: 400, channels: 3, background: '#20304A' } }, left: 0, top: 0 }]).png().toBuffer()
  assert.equal((await strayMarks(photo, 78)).count, 0)
})

test('the official logo is drawn inside the reserved rectangle and nothing outside it changes', async () => {
  const sharp = require('sharp')
  const harness = createHarness()
  const logo = await sharp({ create: { width: 600, height: 200, channels: 4, background: '#E20234' } }).png().toBuffer()
  harness.setScenario({ fixtures: {}, env: {}, syntheticFetch: async () => new Response(logo, { headers: { 'content-type': 'image/png' } }) })
  const { placeBrandLogo } = harness.load('lib/studio-artwork-server.ts')
  const { logoArea } = harness.load('lib/logo-area.ts')
  const format = { width: 1170, height: 780 }
  const area = logoArea(format)
  const artwork = await sharp({ create: { width: format.width, height: format.height, channels: 3, background: '#FBF4EB' } }).png().toBuffer()
  const placed = await placeBrandLogo(artwork, format, { onWhite: 'https://logo.invalid/red.png' }, area)
  const changed = await sharp(placed).removeAlpha().raw().toBuffer()
  const before = await sharp(artwork).removeAlpha().raw().toBuffer()
  let outside = 0
  for (let y = 0; y < format.height; y++) {
    for (let x = 0; x < format.width; x++) {
      const index = (y * format.width + x) * 3
      if (Math.abs(changed[index] - before[index]) > 8) {
        const inside = x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height
        if (!inside) outside += 1
      }
    }
  }
  assert.equal(outside, 0, 'no pixel outside the reserved rectangle changes')
  const crop = await sharp(placed).extract({ left: area.x, top: area.y, width: area.width, height: area.height }).removeAlpha().raw().toBuffer()
  let ink = 0
  for (let index = 0; index < crop.length; index += 3) if (crop[index + 1] < 120) ink += 1
  assert.ok(ink > crop.length / 3 * 0.2, 'the logo really is drawn inside the rectangle')
})

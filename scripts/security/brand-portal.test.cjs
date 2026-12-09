/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic tenant and local image fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')

const origin = 'http://synthetic.invalid'
const url = `${origin}/api/brand-settings/portal?tenant=${HEAD}`
const referenceId = '00000000-0000-0000-0000-000000000007'
const revision = '00000000-0000-0000-0000-000000000008'

function setup({ role = 'owner', reference = {}, errors = {} } = {}) {
  const harness = createHarness()
  harness.setScenario({
    authUser: { id: 'auth' }, errors,
    fixtures: {
      tenant_memberships: [{ id: 'mine', tenant_id: HEAD, auth_user_id: 'auth', role_id: role, status: 'active' }],
      roles: [{ id: role, tenant_id: HEAD, key: role }],
      tenant_settings: [{ tenant_id: HEAD, brand_voice: 'Warm and direct' }],
      tenant_brand_references: [
        { id: referenceId, tenant_id: HEAD, revision, retired: false, formats: ['flyer'], content_type: 'image/png', image_base64: 'eA==', ...reference },
        { id: referenceId, tenant_id: DEMO, revision, retired: false, formats: ['flyer'], content_type: 'image/png', image_base64: 'eQ==' },
      ],
    },
  })
  return {
    route: harness.load('app/api/brand-settings/portal/route.ts'),
    lib: harness.load('lib/brand-portal.ts'), harness,
  }
}

function designRequest(body, requestOrigin = origin) {
  return new Request(url, { method: 'PUT', headers: { Origin: requestOrigin }, body: JSON.stringify(body) })
}

test('brand guidelines use the existing settings permission and a tenant-scoped revision', async () => {
  const { route, lib, harness } = setup()
  const design = { ...lib.emptyBrandDesign, primaryColor: '#193ba1', headingFont: '  Inter  ' }
  assert.equal((await route.PUT(designRequest({ design, revision: null }, 'https://other.invalid'))).status, 403)
  assert.equal((await route.PUT(designRequest({ design: { ...design, primaryColor: 'invalid' }, revision: null }))).status, 400)
  assert.equal((await route.PUT(designRequest({ design, revision }))).status, 409)
  const update = harness.getWrites().find(write => write.operation === 'update')
  assert.ok(update.filters.some(filter => filter.join(':') === `eq:tenant_id:${HEAD}`))
  assert.ok(update.filters.some(filter => filter.join(':') === `eq:revision:${revision}`))
  const response = await route.PUT(designRequest({ design, revision: null }))
  assert.equal(response.status, 200)
  const saved = await response.json()
  assert.equal(saved.design.primaryColor, '#193BA1')
  assert.equal(saved.design.headingFont, 'Inter')
  assert.equal(harness.getWrites().find(write => write.operation === 'insert').payload.tenant_id, HEAD)
  assert.equal((await setup({ role: 'staff' }).route.PUT(designRequest({ design, revision: null }))).status, 403)
})

test('composer reads brand guidance with active references restricted by tenant and format', async () => {
  const { route, harness } = setup()
  const response = await route.GET(new Request(`${url}&kind=event`))
  assert.equal(response.status, 200)
  assert.equal((await response.json()).voice, 'Warm and direct')
  const list = harness.getQueries().find(query => query.table === 'tenant_brand_references')
  assert.ok(list.filters.some(([method, key, value]) => method === 'eq' && key === 'tenant_id' && value === HEAD))
  assert.ok(list.filters.some(([method, key, value]) => method === 'eq' && key === 'retired' && value === false))
  assert.equal(JSON.stringify(list.filters.find(filter => filter[0] === 'overlaps')), '["overlaps","formats",["flyer","banner"]]')
  assert.ok(!list.filters.find(([method]) => method === 'select')[1].includes('image_base64'))
  assert.equal((await route.GET(new Request(`${url}&kind=event&id=${referenceId}&tenant=${DEMO}`))).status, 400)
  assert.equal((await setup({ role: 'staff' }).route.GET(new Request(`${url}&kind=event`))).status, 403)

  const retired = setup({ reference: { retired: true } }).route
  const imageUrl = `${url}&id=${referenceId}&revision=${revision}`
  assert.equal((await retired.GET(new Request(`${imageUrl}&kind=event`))).status, 404)
  const privateImage = await retired.GET(new Request(imageUrl))
  assert.equal(privateImage.status, 200)
  assert.equal(privateImage.headers.get('cache-control'), 'private, no-store')
  assert.equal(await privateImage.text(), 'x')
})

test('brand reference uploads validate image bytes and save the image and metadata in one write', async () => {
  const { route, harness } = setup()
  const form = new FormData()
  form.set('title', 'Recital flyer')
  form.set('notes', 'Keep the title large')
  form.append('formats', 'flyer')
  form.set('retired', 'false')
  const request = () => new Request(url, { method: 'POST', headers: { Origin: origin }, body: form })
  form.set('image', new Blob(['invalid'], { type: 'image/png' }), 'fake.png')
  assert.equal((await route.POST(request())).status, 400)
  assert.equal(harness.getWrites().length, 0)

  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#193ba1' } }).png().toBuffer()
  form.set('image', new Blob([image], { type: 'image/png' }), 'flyer.png')
  assert.equal((await route.POST(request())).status, 201)
  const write = harness.getWrites().find(record => record.table === 'tenant_brand_references')
  assert.equal(write.payload.tenant_id, HEAD)
  assert.equal(write.payload.title, 'Recital flyer')
  assert.equal(write.payload.image_base64, image.toString('base64'))
})

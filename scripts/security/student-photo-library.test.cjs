/* eslint-disable @typescript-eslint/no-require-imports -- Local image fixture and synthetic tenant database. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')

const origin = 'https://synthetic.invalid'
const photo = '00000000-0000-0000-0000-000000000987'
const crop = '00000000-0000-0000-0000-000000000986'
const revision = '00000000-0000-0000-0000-000000000985'
const article = '00000000-0000-0000-0000-000000000984'
const url = `${origin}/api/student-photos?tenant=${HEAD}`
const cropPath = `/api/website-content/assets?tenant=${HEAD}&crop=${crop}`
const readerParams = { WEBSITE_CONTENT_TENANT_ID: HEAD, WEBSITE_CONTENT_READ_TOKEN: 'long-synthetic-website-reader-token-001' }
const makeFixture = () => sharp({ create: { width: 240, height: 160, channels: 3, background: '#183753' } }).png().toBuffer()

function setup({ role = 'owner', image, items = [], assets = [], rpcResults, rpcErrors, queryResult, syntheticFetch } = {}) {
  const harness = createHarness()
  harness.setScenario({
    env: { ...readerParams, CLOUDINARY_CLOUD_NAME: 'synthetic-cloud', CLOUDINARY_API_KEY: 'synthetic-key', CLOUDINARY_API_SECRET: 'synthetic-secret' },
    authUser: { id: 'auth' }, rpcResults, rpcErrors, queryResult, syntheticFetch,
    fixtures: {
      tenant_memberships: [{ id: 'mine', tenant_id: HEAD, auth_user_id: 'auth', role_id: role, status: 'active' }],
      roles: [{ id: role, tenant_id: HEAD, key: role }],
      tenant_student_photos_eligible: image ? [{ id: photo, tenant_id: HEAD, revision, title: 'Concert rehearsal', image_base64: image.toString('base64'), effective_uses: ['website'] }] : [],
      website_content: items,
      website_content_assets: assets,
    },
  })
  return harness
}

function uploadForm(file) {
  const form = new FormData()
  form.set('title', 'Rehearsal')
  form.set('tags', 'Strings, strings, Spring')
  form.set('approval_note', 'Permission recorded for the recital website')
  form.append('approved_uses', 'website')
  if (file) form.set('image', new Blob([file], { type: 'image/png' }), 'rehearsal.png')
  return form
}

test('photo uploads validate data, require same-origin Settings access and keep the original in tenant storage', async () => {
  const harness = setup()
  const route = harness.load('app/api/student-photos/route.ts')
  const request = (form, source = origin) => new Request(url, { method: 'POST', headers: { Origin: source }, body: form })
  const image = await makeFixture()
  assert.equal((await route.POST(request(uploadForm(image), 'https://other.invalid'))).status, 403)
  const staff = setup({ role: 'staff' }).load('app/api/student-photos/route.ts')
  assert.equal((await staff.POST(request(uploadForm(image)))).status, 403)
  assert.equal((await route.POST(request(uploadForm(Buffer.from('not a photo'))))).status, 400)
  assert.equal(harness.getWrites().length, 0)

  const response = await route.POST(request(uploadForm(image)))
  assert.equal(response.status, 201)
  const write = harness.getWrites().find(record => record.table === 'tenant_student_photos')
  assert.equal(write.payload.tenant_id, HEAD)
  assert.equal(write.payload.image_base64, image.toString('base64'))
  assert.equal(JSON.stringify(write.payload.tags), '["strings","spring"]')
  assert.equal(JSON.stringify(write.payload.approved_uses), '["website"]')
  assert.ok(!write.filters.find(([method]) => method === 'select')[1].includes('image_base64'))
})

test('the picker requests only approved photos and cannot commit a crop if approval is withdrawn during processing', async () => {
  const image = await makeFixture()
  const harness = setup({ image })
  const route = harness.load('app/api/student-photos/route.ts')
  assert.equal((await route.GET(new Request(`${url}&tenant=${DEMO}&approved=true`))).status, 400)
  assert.equal((await route.GET(new Request(`${url}&approved=true&use=print`))).status, 200)
  const list = harness.getQueries().find(query => query.table === 'tenant_student_photos_eligible')
  assert.equal(JSON.stringify(list.filters.find(filter => filter[0] === 'contains')), '["contains","effective_uses",["print"]]')
  assert.ok(!list.filters.find(([method]) => method === 'select')[1].includes('approval_note'))
  const request = () => new Request(`${url}&id=${photo}&action=crop&use=website`, {
    method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ ratio: 'portrait', x: 50, y: 50 }),
  })
  assert.equal((await route.POST(request())).status, 409)
  const store = harness.getQueries().find(entry => entry.table === 'store_student_photo_crop')
  assert.equal(store.payload.p_tenant, HEAD)
  assert.equal(store.payload.p_use, 'website')
  const output = await sharp(Buffer.from(store.payload.p_image, 'base64')).metadata()
  assert.equal(output.format, 'jpeg')
  assert.equal(output.width, 128)
  assert.equal(output.height, 160)
  assert.equal(output.exif, undefined)

  const approved = setup({ image, rpcResults: { store_student_photo_crop: crop } }).load('app/api/student-photos/route.ts')
  assert.deepEqual(await (await approved.POST(request())).json(), { url: cropPath })
})

test('private and public crop reads use live approvals for the requested output', async () => {
  const jpg = await sharp(await makeFixture()).jpeg().toBuffer()
  const published = { tenant_id: HEAD, published: { kind: 'article', image: cropPath } }
  const allowed = setup({ items: [published], rpcResults: { read_student_photo_crop: jpg.toString('base64') } })
  const privateRoute = allowed.load('app/api/website-content/assets/route.ts')
  const publicRoute = allowed.load('app/api/website-content/public/assets/route.ts')
  const publicRequest = new Request(`${origin}/api/website-content/public/assets?crop=${crop}`)
  assert.equal((await privateRoute.HEAD(new Request(`${origin}${cropPath}&use=print`, { method: 'HEAD' }))).status, 204)
  const visible = await publicRoute.GET(publicRequest)
  assert.equal(visible.status, 200)
  assert.equal(visible.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual(allowed.getQueries().filter(query => query.table === 'read_student_photo_crop').map(query => query.payload.p_use), ['print', 'website'])

  const removed = setup({ items: [published] })
  assert.equal((await removed.load('app/api/website-content/public/assets/route.ts').GET(publicRequest)).status, 404)
  assert.equal((await removed.load('app/api/website-content/assets/route.ts').HEAD(new Request(`${origin}${cropPath}&use=print`, { method: 'HEAD' }))).status, 404)
  const hidden = setup({ items: [{ tenant_id: HEAD, published: { kind: 'event', image: cropPath, artworkImage: 'other-artwork' } }] })
  assert.equal((await hidden.load('app/api/website-content/public/assets/route.ts').GET(publicRequest)).status, 404)
  assert.ok(!hidden.getQueries().some(query => query.table === 'read_student_photo_crop'))
})

test('Studio artwork keeps its source approval for upload and public delivery', async () => {
  const png = await makeFixture()
  const jpg = await sharp(png).jpeg().toBuffer()
  const request = () => new Request(`${origin}/api/website-content/assets?tenant=${HEAD}`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'image/png', 'x-studio-photo-crop': crop }, body: png,
  })
  const blocked = setup()
  assert.equal((await blocked.load('app/api/website-content/assets/route.ts').POST(request())).status, 409)
  assert.equal(blocked.getWrites().filter(write => write.table === 'website_content_assets').length, 0)
  const source = { read_student_photo_crop: jpg.toString('base64') }
  const allowed = setup({ rpcResults: source, syntheticFetch: async (_url, options) => Response.json({
    public_id: options.body.get('public_id'), resource_type: 'image', type: 'authenticated', asset_id: 'artwork', format: 'png',
  }) })
  assert.equal((await allowed.load('app/api/website-content/assets/route.ts').POST(request())).status, 201)
  const saved = allowed.getWrites().find(write => write.table === 'website_content_assets').payload
  assert.equal(saved.tenant_id, HEAD)
  assert.equal(saved.source_photo_crop_id, crop)
  const artwork = { id: revision, tenant_id: HEAD, source_photo_crop_id: crop, cloudinary_asset_id: 'artwork' }
  const published = { tenant_id: HEAD, published: { kind: 'announcement', artwork: 'upload', artworkImage: `/api/website-content/assets?tenant=${HEAD}&id=${artwork.id}` } }
  const publicRequest = new Request(`${origin}/api/website-content/public/assets?id=${artwork.id}`)
  const revoked = setup({ assets: [artwork], items: [published] })
  assert.equal((await revoked.load('app/api/website-content/public/assets/route.ts').GET(publicRequest)).status, 404)
  assert.deepEqual({ ...revoked.getQueries().find(query => query.table === 'read_student_photo_crop').payload },
    { p_tenant: HEAD, p_crop: crop, p_use: 'website' })
  const visible = setup({ assets: [artwork], items: [published], rpcResults: source,
    syntheticFetch: async () => new Response(png, { headers: { 'Content-Type': 'image/png' } }) })
  assert.equal((await visible.load('app/api/website-content/public/assets/route.ts').GET(publicRequest)).status, 200)
})

test('publish reports withdrawn approval without discarding the draft and image suggestions refuse student-photo crops', async () => {
  const harness = setup({ rpcErrors: { website_content_command: { code: 'P0787' } } })
  const route = harness.load('app/api/website-content/route.ts')
  const response = await route.POST(new Request(`${origin}/api/website-content?tenant=${HEAD}`, {
    method: 'POST', headers: { Origin: origin },
    body: JSON.stringify({ action: 'publish', revision: 0, item: { id: article, kind: 'article', title: 'Recital', body: 'Program notes.', image: cropPath, imageAlt: 'String section' } }),
  }))
  assert.equal(response.status, 409)
  assert.match((await response.json()).error, /no longer approved for website use/)
  const suggestions = harness.load('app/api/website-content/suggest/route.ts')
  const suggestion = await suggestions.POST(new Request(`${origin}/api/website-content/suggest?tenant=${HEAD}`, {
    method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ field: 'imageAlt', asset: cropPath }),
  }))
  assert.equal(suggestion.status, 400)
})

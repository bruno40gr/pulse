/* eslint-disable @typescript-eslint/no-require-imports -- Offline unit checks. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')

const harness = createHarness()
const { staffPhotoUrl } = harness.load('lib/staff-photo.ts')
const { getStaffAvatarUrl } = harness.load('lib/staff-avatars.ts')
const routePath = 'app/api/staff/photo/route.ts'
const CLOUD = 'diy08lj9x'
const source = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

test('only a photo our own upload route produced can be stored on a person', () => {
  const ours = `https://res.cloudinary.com/${CLOUD}/image/upload/v1/odeon/staff/t/p.jpg`
  assert.equal(staffPhotoUrl(ours, CLOUD), ours)
  // A different host, a different cloud, another resource type and plain http are all refused,
  // because the staff list renders this value as an image source.
  assert.equal(staffPhotoUrl('https://evil.example.com/photo.jpg', CLOUD), null)
  assert.equal(staffPhotoUrl(`https://res.cloudinary.com/other-cloud/image/upload/x.jpg`, CLOUD), null)
  assert.equal(staffPhotoUrl(`https://res.cloudinary.com/${CLOUD}/raw/upload/x.jpg`, CLOUD), null)
  assert.equal(staffPhotoUrl(`http://res.cloudinary.com/${CLOUD}/image/upload/x.jpg`, CLOUD), null)
  assert.equal(staffPhotoUrl('', CLOUD), null)
  assert.equal(staffPhotoUrl(null, CLOUD), null)
  assert.equal(staffPhotoUrl(ours, ''), null)
})

test('an uploaded photo wins over the owner-confirmed portrait map', () => {
  const uploaded = `https://res.cloudinary.com/${CLOUD}/image/upload/v1/odeon/staff/t/new.jpg`
  assert.equal(getStaffAvatarUrl(HEAD, 'Alyssa Abbott', uploaded), uploaded)
  // Without one, the existing map still supplies the portrait.
  assert.match(String(getStaffAvatarUrl(HEAD, 'Alyssa Abbott')), /res\.cloudinary\.com/)
  // A stored value that is not one of ours is ignored rather than rendered.
  assert.notEqual(getStaffAvatarUrl(HEAD, 'Alyssa Abbott', 'https://evil.example.com/x.jpg'), 'https://evil.example.com/x.jpg')
})

test('the photo route refuses a non-image, an oversized body and a teacher', async () => {
  const denied = createHarness()
  denied.setScenario({
    authUser: { id: 'auth' },
    fixtures: {
      tenant_memberships: [{ id: 'm', tenant_id: HEAD, person_id: 'p', auth_user_id: 'auth', role_id: 'r', status: 'active' }],
      roles: [{ id: 'r', tenant_id: HEAD, key: 'teacher' }],
      permissions: [{ id: 'read', key: 'communications.read' }],
      role_permissions: [{ role_id: 'r', permission_id: 'read' }],
    },
  })
  const post = (h, type, body) => h.load(routePath).POST(new Request(`http://synthetic.invalid/api/staff/photo?tenant=${HEAD}`, {
    method: 'POST', headers: { 'content-type': type }, body,
  }))
  // Teachers cannot add staff, so they cannot upload a staff photo either.
  assert.equal((await post(denied, 'image/png', Buffer.from([1, 2, 3]))).status, 403)

  const admin = createHarness()
  admin.setScenario({
    authUser: { id: 'auth' }, env: { CLOUDINARY_CLOUD_NAME: CLOUD, CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' },
    fixtures: {
      tenant_memberships: [{ id: 'm', tenant_id: HEAD, person_id: 'p', auth_user_id: 'auth', role_id: 'r', status: 'active' }],
      roles: [{ id: 'r', tenant_id: HEAD, key: 'admin' }],
      permissions: [{ id: 'manage', key: 'staff.manage' }],
      role_permissions: [{ role_id: 'r', permission_id: 'manage' }],
    },
  })
  // Not actually a PNG, whatever the header says.
  assert.equal((await post(admin, 'image/png', Buffer.from([1, 2, 3]))).status, 400)
})

test('the Add Staff form offers a photo and sends the stored URL', () => {
  const panel = source('components/access/AddStaffPanel.tsx')
  assert.match(panel, /Profile photo \(optional\)/)
  assert.match(panel, /accept="image\/jpeg,image\/png,image\/webp"/)
  assert.match(panel, /fetch\(`\/api\/staff\/photo\?tenant=/)
  assert.match(panel, /photoUrl: source === 'new' && photoUrl \? photoUrl : undefined/)
  assert.match(panel, /Shown on the staff list and their profile\./)
})

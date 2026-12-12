// A won lead must become the contact it enrolled as, or it stays a lead forever.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', '..')
const route = fs.readFileSync(path.join(root, 'app/api/leads/[id]/person/route.ts'), 'utf8')

test('linking a lead to a person requires lead management', () => {
  assert.match(route, /PERMISSIONS\.leadsManage/)
  assert.match(route, /authorizeTenantRequest\(request/)
})

test('the link never overwrites an existing one', () => {
  assert.match(route, /already linked to a different contact/)
  assert.match(route, /\.is\('person_id', null\)/)
})

test('the link refuses people outside the tenant and never creates them', () => {
  assert.match(route, /\.eq\('tenant_id', access\.tenantId\)\.eq\('id', personId\)/)
  assert.match(route, /not in this account/)
  assert.doesNotMatch(route, /from\('people'\)\.insert/)
})

test('the lead keeps its won status when linked', () => {
  assert.match(route, /\.update\(\{ person_id: personId \}\)/)
  assert.doesNotMatch(route, /update\(\{[^}]*status:/)
})

test('an existing family is named only when a real account is found', () => {
  const route = fs.readFileSync(path.join(root, 'app/api/academy/enrollments/route.ts'), 'utf8')
  assert.match(route, /existing_household: household/)
  assert.match(route, /if \(held\.data\?\.length\) return null/)
  assert.match(route, /if \(people\.data\?\.length === 1 && people\.data\[0\]\.id !== payer\)/)
  assert.doesNotMatch(route, /creates_household/)
})

test('enrolment links the won leads it just enrolled', () => {
  const route = fs.readFileSync(path.join(root, 'app/api/academy/enrollments/route.ts'), 'utf8')
  assert.match(route, /if \(body\.action === 'apply'\) await linkWonLeads/)
  assert.match(route, /\.eq\('status', 'won'\)\.is\('person_id', null\)/)
  assert.match(route, /\.update\(\{ person_id: person \}\)/)
})

test('a won lead is recognised as an existing student once linked', () => {
  const leads = fs.readFileSync(path.join(root, 'app/api/leads/route.ts'), 'utf8')
  assert.match(leads, /row\.person_id \|\| \['contacted', 'booked', 'processing', 'won'\]/)
  assert.match(leads, /opportunity_origin: 'existing_student' \| 'new_lead'/)
})

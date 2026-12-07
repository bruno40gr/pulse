/* eslint-disable @typescript-eslint/no-require-imports -- Enrolment single-source contract. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { existsSync, readdirSync, readFileSync, statSync } = require('node:fs')
const { join, relative, sep } = require('node:path')

const root = join(__dirname, '../..')
const OWNER = join('lib', 'enrollment', 'academy-staff-enrollment.ts')
const SHIM = join('beta-source', 'lib', 'academy-staff-enrollment.ts')

/**
 * Rules that must exist once. They are the ones the two copies disagreed about:
 * the prototype's `enrollmentStepError` had no notion of the school's configured
 * services, so a lesson length the school does not teach was accepted in the demo and
 * refused in the product. See `Platform › ODE-70`.
 */
const OWNED = ['enrollmentStepError', 'validLessonDuration', 'personFieldErrors', 'newStaffEnrollment', 'personDetailsError']

function sources(dir, found = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) { sources(full, found); continue }
    if (name.endsWith('.ts') || name.endsWith('.tsx')) found.push(full)
  }
  return found
}

const files = ['lib', 'beta-source', 'components', 'app'].flatMap(dir => sources(join(root, dir)))
const rel = file => relative(root, file).split(sep).join('/')

test('each enrolment rule is defined once, in the module that owns it', () => {
  for (const name of OWNED) {
    const definers = files.filter(file => new RegExp(`^export (function|const) ${name}\\b`, 'm').test(readFileSync(file, 'utf8'))).map(rel).sort()
    assert.deepEqual(definers, [rel(join(root, OWNER))], `${name} must be defined only in the owning module`)
  }
})

test('the prototype path is a re-export, never a second copy', () => {
  // A copy pasted back in here is how the two behaviours diverged the first time.
  assert.ok(existsSync(join(root, SHIM)), 'the prototype import path is still used, so it must exist as a re-export')
  const statements = readFileSync(join(root, SHIM), 'utf8').split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('//') && !line.startsWith('/*') && !line.startsWith('*') && !line.startsWith("'use client"))
  assert.ok(statements.length > 0, 'the shim must export something')
  assert.ok(statements.every(line => line.startsWith('export') && line.includes('@/lib/')),
    'the prototype path may only re-export the owning module')
  assert.ok(statements.every(line => line.includes('@/lib/enrollment/academy-staff-enrollment')),
    'the prototype path must re-export the enrolment rules, not something else')
})

test('the third copy stays deleted', () => {
  // `lib/academy-staff-enrollment.ts` was a 93-line subset that the retired prototype
  // route imported. Two copies was the bug; three was the habit.
  assert.equal(existsSync(join(root, 'lib', 'academy-staff-enrollment.ts')), false,
    'a second module beside lib/enrollment/ must not reappear')
})

test('every screen renders the promoted composer, not a copy of it', () => {
  const retired = join('beta-source', 'app', 'content-studio-prototype', 'enrollment', 'StaffEnrollment.tsx')
  assert.equal(existsSync(join(root, retired)), false, 'the prototype composer is retired')
  // Only import specifiers that point at a composer module count: a type import from
  // `academy-staff-enrollment` is not a screen rendering a copy of it.
  const specifiers = new Set()
  for (const file of files) {
    for (const match of readFileSync(file, 'utf8').matchAll(/from '([^']*enrollment\/StaffEnrollment)'/g)) specifiers.add(match[1])
  }
  assert.ok(specifiers.size > 0, 'the prototype screens still use the composer, so this test has something to check')
  assert.deepEqual([...specifiers], ['@/components/enrollment/StaffEnrollment'],
    'every composer import must point at the promoted one')
})

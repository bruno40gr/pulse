/* eslint-disable @typescript-eslint/no-require-imports -- Offline pure-helper test. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const root = path.resolve(__dirname, '../..')
function load(file, dependencies = {}) {
  const loaded = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  vm.runInNewContext(code, {
    module: loaded, exports: loaded.exports,
    require: id => {
      if (id in dependencies) return dependencies[id]
      throw new Error(`Unexpected dependency: ${id}`)
    },
  })
  return loaded.exports
}

const calendar = load('beta-source/lib/beta-academy-calendar.ts', {
  './academy-session': { lessonOccurrenceId: () => 'occurrence' },
})

test('connected school date uses the saved timezone, not the browser date', () => {
  const now = new Date('2026-12-01T07:30:00Z')
  assert.equal(calendar.betaTodayInTimezone('America/Los_Angeles', now), '2026-11-30')
  assert.equal(calendar.betaTodayInTimezone('Europe/London', now), '2026-12-01')
})

test('missing or invalid timezone falls back to the current UTC date', () => {
  const now = new Date('2026-12-01T07:30:00Z')
  assert.equal(calendar.betaTodayInTimezone(undefined, now), '2026-12-01')
  assert.equal(calendar.betaTodayInTimezone('Not/AZone', now), '2026-12-01')
})

test('connected calendar uses the computed date while sample calendars keep the preview date', () => {
  const source = fs.readFileSync(path.join(root, 'beta-source/app/odeon-demo/DemoWorkspace.tsx'), 'utf8')
  assert.match(source, /const today = useMemo\(\(\) => accountWorkspace \? betaTodayInTimezone\(timezone\) : betaPreviewToday/)
  assert.match(source, /Array\.from\(\{ length: 56 \}, \(_, index\) => betaShiftDate\(today, index\)\)/)
  assert.match(source, /today=\{today\}/)
  assert.doesNotMatch(source, /Array\.from\(\{ length: 56 \}, \(_, index\) => betaShiftDate\(betaPreviewToday, index\)\)/)
})

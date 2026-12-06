/* eslint-disable @typescript-eslint/no-require-imports -- Drawer stacking contract. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readdirSync, readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')

const roots = ['beta-source', 'components', 'app']

function sources(dir) {
  return readdirSync(dir).flatMap(entry => {
    const path = join(dir, entry)
    if (entry === 'node_modules' || entry.startsWith('.')) return []
    if (statSync(path).isDirectory()) return sources(path)
    return path.endsWith('.tsx') ? [path] : []
  })
}

/** A drawer opened while another drawer is open would sit on top of it. */
function nestedDrawers(text) {
  const opens = [...text.matchAll(/<SlidePanel\b/g)].map(match => match.index)
  return opens.some(start => {
    const closing = text.indexOf('</SlidePanel>', start)
    if (closing === -1) return false
    return opens.some(other => other > start && other < closing)
  })
}

test('a drawer never opens inside another drawer', () => {
  const offenders = []
  for (const root of roots) {
    for (const file of sources(root)) {
      if (nestedDrawers(readFileSync(file, 'utf8'))) offenders.push(file)
    }
  }
  assert.deepEqual(offenders, [], 'a dialog over a drawer is fine; a drawer over a drawer is not - use Modal')
})

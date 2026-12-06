/* eslint-disable @typescript-eslint/no-require-imports -- Dialog height contract. */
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

/** The opening tag, read through braces so a prop expression cannot end it early. */
function openingTag(text, start) {
  let depth = 0
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (char === '{') depth += 1
    else if (char === '}') depth -= 1
    else if (char === '>' && depth === 0) return text.slice(start, index + 1)
  }
  return text.slice(start)
}

test('a dialog whose content a switch reveals declares a fixed height', () => {
  const offenders = []
  for (const root of roots) {
    for (const file of sources(root)) {
      const text = readFileSync(file, 'utf8')
      for (let index = text.indexOf('<Modal'); index !== -1; index = text.indexOf('<Modal', index + 1)) {
        // Only a real element, not the string in an import.
        if (!/[\s>]/.test(text[index + 6] || '')) continue
        const tag = openingTag(text, index)
        if (tag.includes('layout=')) continue
        // A switch inside means content can appear or disappear while the dialog is open.
        if (text.slice(index + tag.length, index + tag.length + 4000).includes('<Switch')) {
          offenders.push(`${file}: ${tag.slice(0, 60)}...`)
        }
      }
    }
  }
  assert.deepEqual(offenders, [], 'use layout="fixed" so the dialog does not resize as its content changes')
})

test('the rule stays written down next to the layout rules', () => {
  const rules = readFileSync(join(__dirname, '../../docs/ui-layout-rules.md'), 'utf8')
  assert.match(rules, /## Dialogs keep one height/)
  assert.match(rules, /layout="fixed"/)
  assert.match(rules, /A skeleton must mimic the layout that is arriving/)
})

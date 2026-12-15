#!/usr/bin/env node
/**
 * Preview importing the design system's brand.tokens.json into Pulse Brand.
 * Prints what maps, what cannot, and the per-programme direction Studio would receive.
 * Never writes to a database.
 */
const fs = require('node:fs')
const path = require('node:path')
const { createHarness } = require('./security/synthetic-harness.cjs')

const root = process.env.HEADLINER_DS_ROOT || '/Users/brunowong/headliner-app'
const file = path.join(root, 'brand.tokens.json')
if (!fs.existsSync(file)) {
  console.error(`No brand.tokens.json in ${root}. Run the design system exporter first.`)
  process.exit(1)
}
const tokens = JSON.parse(fs.readFileSync(file, 'utf8'))
const lib = createHarness().load('lib/brand-portal.ts')

const design = lib.parseBrandDesign({
  primaryColor: tokens.colors.primary,
  secondaryColor: tokens.colors.secondary,
  accentColor: tokens.colors.accent,
  extraColors: tokens.colors.extra,
  typography: { kerning: tokens.kerning, faces: tokens.faces, roles: tokens.roles },
  palettes: tokens.palettes,
  layoutRules: tokens.visualGuidelines,
  headingFont: tokens.faces.expressive,
  bodyFont: tokens.faces.body,
  voiceExamples: '',
  website: '',
})

const perProgram = tokens.palettes.map(palette => {
  const scoped = { ...design, palettes: [palette] }
  return { palette: palette.name, type: lib.brandTypographyDirection(scoped), colours: lib.brandPaletteDirection(scoped) }
})

console.log('Mapped into Brand')
console.log(`  colours: ${design.primaryColor} / ${design.secondaryColor} / ${design.accentColor} + ${design.extraColors.length} extra`)
console.log(`  faces: ${design.typography.faces.expressive} / ${design.typography.faces.serious} / ${design.typography.faces.body} (kerning ${design.typography.kerning})`)
console.log(`  roles: ${design.typography.roles.map(role => role.key).join(', ')}`)
console.log(`  palettes: ${design.palettes.length} (${design.palettes.map(palette => palette.name).join(', ')})`)
console.log(`  visual guidelines: ${design.layoutRules.length} characters`)

console.log('\nUnmapped tokens')
for (const entry of tokens.unmapped) console.log(`  - ${entry.token}: ${entry.reason}`)

console.log('\nConflicts resolved in favour of Brand fields')
for (const entry of tokens.conflicts) console.log(`  - ${entry.field}: ${entry.values.join(' vs ')} → ${entry.resolution}`)

console.log('\nProgramme direction passed to generation')
for (const program of perProgram) {
  console.log(`  ${program.palette}`)
  console.log(`    ${program.type || '(no typography)'}`)
  console.log(`    ${program.colours || '(no colour distribution)'}`)
}

console.log('\nNot written: staging population needs a staging tenant. No database was touched.')

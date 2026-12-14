/* eslint-disable @typescript-eslint/no-require-imports -- Offline Studio copy and behaviour contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const read = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

test('the reference upload is an input to the create flow, which sits under Templates', () => {
  const studio = read('components/content-studio/ContentStudio.tsx')
  // Reference designs are inputs, not a destination beside Templates.
  assert.doesNotMatch(studio, /'Reference designs'/)
  assert.doesNotMatch(studio, /studioSection === 'references'/)
  assert.doesNotMatch(studio, /returnTo/)
  // The create flow and the review trail both start at Templates.
  assert.match(studio, /createTemplate: 'Create template'/)
  assert.match(studio, /reviewTemplate: 'Review template'/)
  assert.match(studio, /studioSection === 'createTemplate' \|\| studioSection === 'reviewTemplate' \? \['templates'\]/)
  assert.match(studio, /setStudioSection\('createTemplate'\)/)
  assert.match(studio, /studioSection === 'createTemplate' && <StudioTemplateReferences/)
})

test('a reference reads as an uploaded input and the review is not called an editor', () => {
  const references = read('components/content-studio/StudioTemplateReferences.tsx')
  assert.match(references, />Create template from this</)
  assert.doesNotMatch(references, />Add template</)
  const review = read('components/content-studio/ReferenceTemplateEditor.tsx')
  assert.match(review, /title="Review template"/)
  assert.doesNotMatch(review, /Template Editor/)
  // Guidance is only offered where it changes the image, in the refine dialog.
  assert.doesNotMatch(review, /Design guidance/)
  assert.match(review, /Refine guidance/)
})

test('the review screen carries the Templates trail', () => {
  const studio = read('components/content-studio/ContentStudio.tsx')
  assert.match(studio, /breadcrumbs=\{\[\{ label: studioTitles\.templates, onClick:/)
  const review = read('components/content-studio/ReferenceTemplateEditor.tsx')
  assert.match(review, /<PageHeader breadcrumbs=\{breadcrumbs\} title="Review template"/)
})

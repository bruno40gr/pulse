/* eslint-disable @typescript-eslint/no-require-imports -- Offline Studio copy and behaviour contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const read = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

test('the reference upload is an input to creating a template from New Image', () => {
  const studio = read('components/content-studio/ContentStudio.tsx')
  // Reference designs are inputs, not a destination beside Templates.
  assert.doesNotMatch(studio, /'Reference designs'/)
  assert.doesNotMatch(studio, /studioSection === 'references'/)
  assert.doesNotMatch(studio, /returnTo/)
  // Template creation remains the actual reference workflow, entered from New Image.
  assert.match(studio, /createTemplate: 'Create template'/)
  assert.match(studio, /reviewTemplate: 'Review template'/)
  assert.match(studio, /studioSection === 'newDesign' \|\| studioSection === 'templates'/)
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

test('the review screen returns explicitly to New Image with the shared breadcrumb trail', () => {
  const studio = read('components/content-studio/ContentStudio.tsx')
  assert.match(studio, /breadcrumbs=\{\[\{ label: 'New Image'/)
  assert.match(studio, /onBack=\{\(\) => \{ if \(!busy.*navigateStudio\('newDesign'\)/)
  const review = read('components/content-studio/ReferenceTemplateEditor.tsx')
  assert.match(review, /onBack=\{onBack\} backLabel="Back to New Image" title="Review template"/)
})

const reference = { id: '10000000-0000-0000-0000-000000000005', revision: '10000000-0000-0000-0000-000000000006',
  title: 'Drum showcase source', observations: 'Bold red headline, neutral ground.', prompt: 'Tightly set bold type.' }
const template = { id: '10000000-0000-0000-0000-000000000009', kind: 'design', title: 'Drum Showcase Poster',
  isDesignTemplate: true, templateCategories: ['banners'], templateReference: reference, designId: 'concert',
  flyerDirection: { composition: 'standard', panel: 'dark', headline: 'plain', cta: 'band' } }
// The workspace read and the save both return the stored draft rows. This mirrors the
// database's `saved := p_item || status` and its jsonb workspace projection.
function owner(action = 'save') {
  return { authUser: { id: 'auth' }, fixtures: {
    tenant_memberships: [{ id: 'membership', tenant_id: HEAD, person_id: 'staff', auth_user_id: 'auth', role_id: 'role', status: 'active' }],
    roles: [{ id: 'role', tenant_id: HEAD, key: 'owner' }], role_permissions: [], permissions: [],
  }, rpcResult: ({ name, payload }) => name === 'website_content_command' ? { data: {
    revision: Number(payload.p_revision) + 1,
    items: [{ ...payload.p_item, status: action === 'archive' ? 'archived' : 'draft' }],
  }, error: null } : null }
}
async function save(item, action = 'save') {
  const harness = createHarness()
  harness.setScenario(owner(action))
  const response = await harness.load('app/api/website-content/route.ts').POST(new Request(
    `http://synthetic.invalid/api/website-content?tenant=${HEAD}`,
    { method: 'POST', headers: { origin: 'http://synthetic.invalid', 'content-type': 'application/json' },
      body: JSON.stringify({ action, revision: 0, item }) }))
  assert.equal(response.status, 200)
  const { templateLibrary } = harness.load('lib/studio-library.ts')
  return templateLibrary((await response.json()).items)
}

test('a template saved from the review reads back into the Templates library', async () => {
  const library = await save(template)
  assert.deepEqual(library.templates.map(row => row.id), [template.id])
  assert.equal(library.drafts.length, 0)
  assert.ok(library.templates[0].templateReference, 'the saved template keeps the reference it came from')
  assert.deepEqual(Array.from(library.templates[0].templateCategories), ['banners'])
})

test('an unfinished template is offered back as a draft, and a removed one leaves the library', async () => {
  const draft = await save({ ...template, templateApproval: 'draft' })
  assert.equal(draft.templates.length, 0)
  assert.deepEqual(draft.drafts.map(row => row.id), [template.id])
  const archived = await save({ ...template, status: 'archived' }, 'archive')
  assert.equal(archived.templates.length + archived.drafts.length, 0)
})

test('the Templates screen reads the workspace, not an open design', () => {
  const studio = read('components/content-studio/ContentStudio.tsx')
  assert.match(studio, /const \{ templates: savedTemplates, drafts: templateDrafts \} = templateLibrary\(items\)/)
  const section = studio.slice(studio.indexOf("directEditor && ready && (studioSection === 'newDesign' || studioSection === 'templates') && <>"))
  assert.ok(section, 'the templates library renders on its own, without an open design')
  assert.match(section.slice(0, section.indexOf('\n')), /directEditor && ready && \(studioSection === 'newDesign' \|\| studioSection === 'templates'\) && <>$/,
    'the library must not need an open design')
  assert.match(section, /draft=\{\{ \.\.\.\(draft \?\? libraryDraft\)/)
})

test('New Image opens the template picker and offers template creation in the same workspace', () => {
  const studio = read('components/content-studio/ContentStudio.tsx')
  const action = studio.slice(studio.indexOf('const newDesignAction'), studio.indexOf('\n', studio.indexOf('const newDesignAction')))
  assert.match(action, /window\.location\.href = newImageHref/)
  assert.match(studio, /const newImageHref = .*\/dashboard\/website-content\/studio\/image/)
  assert.doesNotMatch(action, /setStudioSection\('(templates|createTemplate)'\)/)
  // The picker selects a saved template and opens the editor; it offers no create or edit action.
  const picker = studio.slice(studio.indexOf("studioSection === 'newDesign' && (savedTemplates.length"),
    studio.indexOf("studioSection === 'newDesign' || studioSection === 'templates') && <>"))
  assert.match(picker, /savedTemplates=\{savedTemplates\}/)
  assert.match(picker, /onChange=\{settings => void openDesign\(undefined, settings\)\}/)
  assert.match(picker, /onEdit=/)
  // Creating a template is reached only from the Templates screen.
  assert.equal((studio.match(/setStudioSection\('createTemplate'\)/g) || []).length, 1)
  assert.match(studio, /studioSection === 'newDesign' \|\| studioSection === 'templates'\) \?\n\s*<Button onClick=\{\(\) => setStudioSection\('createTemplate'\)\}>Create template<\/Button>/)
  // An empty library still leads somewhere, and it is not the create flow's upload step.
  assert.match(picker, /title="No templates yet"/)
  assert.doesNotMatch(picker, /Go to Templates/)
  // Starting from a library card carries the saved template into the new design.
  assert.match(studio, /setDraft\(template \? \{ \.\.\.next, \.\.\.template \} : next\)/)
})

test('the same saved list feeds the library and the picker, so a new template needs no refresh', async () => {
  const library = await save(template)
  const { templateChoices } = createHarness().load('lib/studio-library.ts')
  // The Templates library and the New design picker both build from this one list.
  const choices = templateChoices(library.templates, false)
  assert.deepEqual(Array.from(choices, choice => choice.name), [template.title])
  assert.equal(choices[0].settings.flyerTemplate, template.id)
  assert.equal(choices[0].saved.templateReference.id, reference.id)
  // Nothing is fetched again: the save response replaces the workspace items it reads.
  const studio = read('components/content-studio/ContentStudio.tsx')
  assert.match(studio, /setItems\(result\.items\); revision\.current = result\.revision/)
  const saveTemplate = studio.slice(studio.indexOf('const saveTemplate'), studio.indexOf('const uploadStudioPhoto'))
  assert.match(saveTemplate, /if \(await command\(\{ \.\.\.template, \.\.\.settings/, 'the library waits for the save response')
  assert.match(saveTemplate, /setStudioSection\('templates'\)/)
})

test('a saved template keeps the layout settings a new design needs', () => {
  const harness = createHarness()
  const { designTemplateSettings } = harness.load('lib/flyer-templates.ts')
  const saved = { ...template, status: 'draft', flyerTypography: { lineSpacing: 110, letterSpacing: 1, textGap: 90 }, imageLayout: 'overlay' }
  const settings = { ...designTemplateSettings(saved), flyerTemplate: saved.id }
  assert.equal(settings.flyerTemplate, saved.id)
  assert.equal(settings.designId, 'concert')
  assert.deepEqual({ ...settings.flyerDirection }, { ...saved.flyerDirection })
  assert.deepEqual({ ...settings.flyerTypography }, { ...saved.flyerTypography })
  assert.equal(settings.imageLayout, 'overlay')
})


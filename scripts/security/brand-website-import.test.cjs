/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic brand import fixtures, no database writes. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

function setup() {
  const harness = createHarness()
  return { ...harness.load('lib/brand-portal.ts'), ...harness.load('lib/brand-website.ts'),
    ...harness.load('lib/brand-fonts.ts'), ...harness.load('lib/brand-website-server.ts') }
}

test('website import accepts a bare domain without weakening public HTTPS validation', () => {
  const { websiteImportUrl } = setup()
  assert.equal(websiteImportUrl('  academy.example.com  ').href, 'https://academy.example.com/')
  assert.equal(websiteImportUrl('www.academy.example.com/about').href, 'https://www.academy.example.com/about')
  assert.equal(websiteImportUrl('https://academy.example.com/').href, 'https://academy.example.com/')
  for (const value of ['', 'localhost', 'school.local', 'javascript:alert(1)', 'http://academy.example.com', 'https://user:pass@academy.example.com']) {
    assert.equal(websiteImportUrl(value), null, value)
  }
})

test('website import fills both structured faces together and survives validation and reopen', () => {
  const lib = setup()
  const initial = lib.parseBrandDesign(lib.emptyBrandDesign)
  const identity = { url: 'https://academy.example.com/', heading: 'Asap', body: 'Inter', canEmbed: false,
    colors: ['#123456', '#FFFFFF', '#345678', '#ABCDEF'], fontLinks: [lib.parseBrandFontLink('https://fonts.google.com/specimen/Asap')],
    layoutRules: 'Headlines use Asap.', roles: [{ key: 'body', face: 'body', weight: 400, leading: 1.5, tracking: 0, transform: 'none', purpose: '' }] }
  const saved = lib.parseBrandDesign(JSON.parse(JSON.stringify(lib.applyWebsiteIdentity(initial, identity))))
  assert.equal(saved.typography.faces.expressive, 'Asap')
  assert.equal(saved.typography.faces.body, 'Inter')
  assert.equal(saved.headingFont, 'Asap')
  assert.equal(saved.bodyFont, 'Inter')
  assert.equal(saved.typography.roles[0].weight, 400)
  assert.equal(saved.palettes[0].name, 'Website')
  assert.equal(saved.fontLinks[0].kind, 'google')
  assert.equal(initial.headingFont, '')
})

test('imports preserve manual choices, alternate face, palettes, metrics and unrelated data', () => {
  const lib = setup()
  const role = { key: 'display', face: 'serious', weight: 800, leading: 1, tracking: 0, transform: 'none', purpose: 'Saved use' }
  const saved = lib.parseBrandDesign({ ...lib.emptyBrandDesign, primaryColor: '#112233', headingFont: 'Georgia',
    bodyFont: 'Arial', layoutRules: 'Saved guidance', typography: { kerning: 'normal', faces: { expressive: 'Georgia', serious: 'Archivo', body: 'Arial' }, roles: [role] },
    palettes: [{ name: 'Saved', program: 'Ensembles', colors: ['#112233', '#FFFFFF', '#000000'] }] })
  const identity = { url: 'https://academy.example.com/', heading: 'Asap', body: 'Inter', canEmbed: false, colors: ['#445566'], layoutRules: 'Imported' }
  const next = lib.applyWebsiteIdentity(saved, identity)
  assert.equal(next.primaryColor, '#112233')
  assert.equal(next.typography.faces.expressive, 'Georgia')
  assert.equal(next.typography.faces.serious, 'Archivo')
  assert.equal(next.typography.roles[0].purpose, 'Saved use')
  assert.equal(next.layoutRules, 'Saved guidance')
  assert.equal(next.palettes[0].name, 'Saved')
  const replaced = lib.applyWebsiteIdentity(saved, identity, true)
  assert.equal(replaced.primaryColor, '#445566')
  assert.equal(replaced.typography.faces.expressive, 'Asap')
  assert.equal(replaced.typography.faces.body, 'Inter')
  assert.equal(replaced.typography.faces.serious, 'Archivo')
  assert.equal(replaced.layoutRules, 'Imported')
  assert.equal(saved.typography.faces.expressive, 'Georgia')
})

test('explicit website import replaces populated colors and fonts and refreshes its palette alongside program palettes', () => {
  const lib = setup()
  const current = lib.parseBrandDesign({ ...lib.emptyBrandDesign, primaryColor: '#17324D', secondaryColor: '#17324D', accentColor: '#17324D',
    headingFont: 'Georgia', bodyFont: 'Arial', palettes: [{ name: 'Concerts', program: 'Ensembles', colors: ['#123456', '#FFFFFF', '#000000'] }] })
  const identity = { url: 'https://academy.example.com/', canEmbed: false, colors: ['#D12345', '#FAF6F0', '#006E84'], heading: 'Archivo', body: 'DM Sans' }
  const saved = lib.parseBrandDesign(JSON.parse(JSON.stringify(lib.applyWebsiteIdentity(current, identity, true))))
  assert.equal(saved.primaryColor, '#D12345')
  assert.equal(saved.secondaryColor, '#FAF6F0')
  assert.equal(saved.accentColor, '#006E84')
  assert.equal(saved.typography.faces.expressive, 'Archivo')
  assert.equal(saved.typography.faces.body, 'DM Sans')
  assert.equal(saved.palettes[0].name, 'Concerts')
  assert.equal(saved.palettes[1].name, 'Website')
  const updated = lib.applyWebsiteIdentity(saved, { ...identity, colors: ['#112233', '#FFFFFF', '#FF3366'] }, true)
  assert.equal(updated.palettes.length, 2)
  assert.equal(updated.palettes[1].colors.join(','), '#112233,#FFFFFF,#FF3366')
  assert.equal(saved.palettes[1].colors[0], '#D12345')
})

test('website entry belongs only to the main brand page and renders no technical detection report', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const read = name => fs.readFileSync(path.join(__dirname, '../..', name), 'utf8')
  const entry = read('components/settings/BrandWebsiteImport.tsx')
  assert.ok(read('components/settings/BrandTab.tsx').includes('<BrandWebsiteImport'))
  assert.ok(!read('components/settings/brand/BrandEditors.tsx').includes('BrandWebsiteImport'))
  assert.ok(!read('components/settings/brand/BrandSourceDialog.tsx').includes('BrandWebsiteImport'))
  for (const text of ['Open source website', 'Display ·', 'Body ·', 'result.warnings', 'Use in draft']) assert.ok(!entry.includes(text), text)
})

test('font sources normalize family links, preserve provider identity, and reject unsafe CSS', () => {
  const lib = setup()
  assert.equal(lib.parseBrandFontLink('https://fonts.google.com/specimen/DM+Sans').family, 'DM Sans')
  assert.equal(lib.parseBrandFontLink('abcdefg').url, 'https://use.typekit.net/abcdefg.css')
  assert.equal(lib.parseBrandFontLink('https://use.typekit.net/abcdefg.css').kind, 'adobe')
  assert.ok(!lib.parseBrandFontLink('https://fonts.googleapis.com/css2?family=Asap&text=Logo').url.includes('text='))
  for (const link of ['https://evil.example.com/site.css', 'https://fonts.googleapis.com.evil.com/css2?family=Asap',
    'http://fonts.googleapis.com/css2?family=Asap', 'https://user:password@use.typekit.net/abcdefg.css',
    'https://use.typekit.net/abcdefg.css?redirect=evil', 'https://fonts.googleapis.com/css2', 'javascript:alert(1)']) {
    assert.throws(() => lib.parseBrandFontLink(link), undefined, link)
  }
  assert.throws(() => lib.parseBrandDesign({ ...lib.emptyBrandDesign, fontLinks: [{ kind: 'google', url: 'https://evil.example.com/site.css', family: 'Asap' }] }))
})

test('CSS variables, provider links, observed metrics and logo candidates are extracted without invented roles', () => {
  const lib = setup()
  const html = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Asap&amp;display=swap">
    <header><img alt="Academy logo" src="/assets/logo.svg"><img alt="Another logo" src="javascript:alert(1)"></header><img alt="Customer logo" src="/partner-logo.svg">
    <style>:root{--headline:Asap;--copy:Arial;--primary:#123456;--accent:#FF3366}
    h1{font-family:var(--headline);font-size:40px;font-weight:800;line-height:44px;letter-spacing:-1px}
    body{font-family:var(--copy);background:#FFFFFF;font-size:16px;font-weight:400;line-height:150%;letter-spacing:normal}</style>`
  const found = lib.extractWebsiteIdentity(html, [], 'https://academy.example.com/')
  assert.equal(found.heading, 'Asap')
  assert.equal(found.body, 'Arial')
  assert.equal(found.colors[0], '#123456')
  assert.equal(found.colors[1], '#FFFFFF')
  assert.equal(found.colors[2], '#FF3366')
  assert.equal(found.roles[0].tracking, -0.025)
  assert.equal(found.roles[1].weight, 400)
  assert.equal(found.fontLinks[0].family, 'Asap')
  assert.equal(found.logos.length, 1)
  assert.equal(found.logos[0].url, 'https://academy.example.com/assets/logo.svg')
  assert.equal(lib.extractWebsiteIdentity('<style>@font-face{font-family:Wrong}h1{font-family:Georgia}</style>', []).roles.length, 0)
  assert.equal(lib.extractWebsiteIdentity('<style>@font-face{font-family:Wrong}</style>', []).heading, '')
})

test('homepage extraction excludes unused modules, conditional overrides and navigation illustrations', () => {
  const lib = setup()
  const html = `<main class="home"><h1 class="headline">Music lessons</h1></main>
    <nav><img src="/lesson-photo.jpg" alt="Piano lesson"><a href="/"><img src="/academy.svg" alt="Academy"></a></nav>`
  const css = `:root{--brand:#D12345;--copy:Inter}body{font-family:var(--copy);background:#FFFFFF}
    .home h1{font-family:var(--missing), 'Archivo', sans-serif}
    .other h1{font-family:Wrong}.other{--brand:#000000}
    @media(max-width:600px){.home h1{font-family:Mobile}}
    .headline:hover{font-family:Hover}`
  const found = lib.extractWebsiteIdentity(html, [css], 'https://academy.example.com/')
  assert.equal(found.heading, 'Archivo')
  assert.equal(found.body, 'Inter')
  assert.equal(found.colors[0], '#D12345')
  assert.equal(found.logos.length, 1)
  assert.equal(found.logos[0].url, 'https://academy.example.com/academy.svg')
  assert.equal(lib.extractWebsiteIdentity('<style>body{font-family:sans-serif}</style>', []).body, '')
})
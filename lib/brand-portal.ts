export const brandFormats = [
  { value: 'flyer', label: 'Flyer' },
  { value: 'banner', label: 'Banner' },
  { value: 'article-cover', label: 'Article cover' },
]

export const brandImageTypes = ['image/jpeg', 'image/png', 'image/webp']
export const maxBrandImageBytes = 4 * 1024 * 1024

export const brandColorFields = [
  { key: 'primaryColor', label: 'Primary color' },
  { key: 'secondaryColor', label: 'Secondary color' },
  { key: 'accentColor', label: 'Accent color' },
] as const

export const emptyBrandDesign = {
  primaryColor: '',
  secondaryColor: '',
  accentColor: '',
  headingFont: '',
  bodyFont: '',
  layoutRules: '',
  voiceExamples: '',
}

export type BrandDesign = typeof emptyBrandDesign

export type BrandReference = {
  id: string
  revision: string
  title: string
  formats: string[]
  notes: string
  retired: boolean
}

export type BrandPortal = {
  design: BrandDesign
  revision: string | null
  references: BrandReference[]
}

export type BrandContext = BrandPortal & {
  voice: string
  guidelines: string
  logos: { onWhite: string; onDark: string }
}

export function brandFormatsForContent(kind: string): string[] | null {
  switch (kind) {
    case 'event': return ['flyer', 'banner']
    case 'deadline':
    case 'announcement': return ['banner']
    case 'article': return ['article-cover']
    default: return null
  }
}

export const brandColorPattern = /^#[0-9a-f]{6}$/i

function textField(value: unknown, limit: number, label: string) {
  if (typeof value !== 'string' || value.length > limit) throw new Error(`${label} must be ${limit.toLocaleString('en-US')} characters or fewer.`)
  return value.trim()
}

export function parseBrandDesign(value: unknown): BrandDesign {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Enter the brand guidelines.')
  const input = value as Record<string, unknown>
  const design = { ...emptyBrandDesign }
  for (const { key, label } of brandColorFields) {
    const color = textField(input[key], 7, label)
    if (color && !brandColorPattern.test(color)) throw new Error(`${label} must be a six-digit hex color, such as #17324D.`)
    design[key] = color.toUpperCase()
  }
  design.headingFont = textField(input.headingFont, 100, 'Heading font')
  design.bodyFont = textField(input.bodyFont, 100, 'Body font')
  design.layoutRules = textField(input.layoutRules, 10000, 'Visual guidelines')
  design.voiceExamples = textField(input.voiceExamples, 10000, 'Writing examples')
  return design
}

export function parseBrandReference(form: FormData) {
  const title = textField(form.get('title'), 120, 'Design name')
  if (!title) throw new Error('Give the design a name.')
  const formats = form.getAll('formats')
  if (!formats.length || formats.some(format => typeof format !== 'string' || !brandFormats.some(option => option.value === format))) {
    throw new Error('Choose at least one use for this design.')
  }
  const retired = form.get('retired')
  if (retired !== 'true' && retired !== 'false') throw new Error('Choose whether this design is active.')
  return {
    title, formats: [...new Set(formats.map(String))], notes: textField(form.get('notes'), 4000, 'Design notes'),
    retired: retired === 'true',
  }
}

export function brandPortalUrl(tenant: string, options: { kind?: string; id?: string; revision?: string } = {}) {
  const query = new URLSearchParams({ tenant })
  if (options.kind) query.set('kind', options.kind)
  if (options.id) query.set('id', options.id)
  if (options.revision) query.set('revision', options.revision)
  return `/api/brand-settings/portal?${query}`
}

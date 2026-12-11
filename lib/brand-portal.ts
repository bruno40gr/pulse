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

export const brandFonts = ['Baloo 2', 'DM Sans', 'Arial', 'Arial Black', 'Courier New', 'Georgia', 'Helvetica', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'system-ui', 'sans-serif', 'serif', 'monospace']
export function brandFontStack(name: string, fallback: string, css?: CSSStyleDeclaration) {
  const variable = name === 'Baloo 2' ? '--font-baloo-2' : name === 'DM Sans' ? '--font-dm-sans' : ''
  if (variable) {
    const loaded = css ? css.getPropertyValue(variable).trim() : 'var(' + variable + ')'
    if (loaded) return loaded + ', ' + fallback
  }
  if (['system-ui', 'sans-serif', 'serif', 'monospace'].includes(name)) return name
  return name ? `${JSON.stringify(name)}, ${fallback}` : fallback
}

export const maxExtraBrandColors = 5
export type BrandPaletteColor = { name: string; hex: string }
export const maxVoiceSourceLength = 50000

export const emptyBrandDesign = {
  primaryColor: '',
  secondaryColor: '',
  accentColor: '',
  headingFont: '',
  bodyFont: '',
  layoutRules: '',
  voiceExamples: '',
  extraColors: [] as BrandPaletteColor[],
  website: '',
}

export type BrandDesign = typeof emptyBrandDesign

export type BrandReference = {
  id: string
  revision: string
  title: string
  formats: string[]
  notes: string
  observations?: string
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
  writingExamples?: string
  logos: { onWhite: string; onDark: string }
}

export function brandFormatsForContent(kind: string): string[] | null {
  switch (kind) {
    case 'event':
    case 'announcement':
    case 'design': return ['flyer', 'banner']
    case 'deadline': return ['banner']
    case 'article': return ['article-cover']
    default: return null
  }
}

export const brandColorPattern = /^#[0-9a-f]{6}$/i

export function brandWebsiteUrl(value: string): URL | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !url.hostname.includes('.') || !/[a-z]/i.test(url.hostname) || url.hostname.endsWith('.') ||
      /(?:^|\.)(?:localhost|local|internal|home|lan|test|invalid)$/.test(url.hostname)) return null
    url.hash = ''
    return url
  } catch { return null }
}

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
  const extras = input.extraColors ?? []
  if (!Array.isArray(extras) || extras.length > maxExtraBrandColors) throw new Error('Use up to eight palette colors.')
  design.extraColors = extras.map((item: unknown) => {
    const entry = item as Partial<BrandPaletteColor> | null
    const name = textField(entry?.name, 40, 'Color name')
    const hex = textField(entry?.hex, 7, 'Color').toUpperCase()
    if (!name || !brandColorPattern.test(hex)) throw new Error('Give each additional color a name and a six-digit hex code.')
    return { name, hex }
  })
  const website = textField(input.website ?? '', 2048, 'Website')
  if (website && !brandWebsiteUrl(website)) throw new Error('Use a public HTTPS website URL.')
  design.website = website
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
    observations: textField(form.get('observations') ?? '', 4000, 'Design observations'),
  }
}

export function brandPortalUrl(tenant: string, options: { kind?: string; id?: string; revision?: string } = {}) {
  const query = new URLSearchParams({ tenant })
  if (options.kind) query.set('kind', options.kind)
  if (options.id) query.set('id', options.id)
  if (options.revision) query.set('revision', options.revision)
  return `/api/brand-settings/portal?${query}`
}

export async function requestBrandSource<T>(tenant: string, action: 'website' | 'github' | 'analyze', body: FormData | Record<string, string>): Promise<T> {
  const query = new URLSearchParams({ tenant, action })
  const multipart = body instanceof FormData
  const response = await fetch(`/api/brand-settings/sources?${query}`, {
    method: 'POST',
    ...(multipart ? {} : { headers: { 'Content-Type': 'application/json' } }),
    body: multipart ? body : JSON.stringify(body),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(typeof result?.error === 'string' ? result.error : 'Studio could not open the brand source.')
  return result
}

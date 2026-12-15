import { parseBrandFontLink } from '@/lib/brand-fonts'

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

export const brandFonts = ['Archivo', 'Asap', 'Baloo 2', 'DM Sans', 'Arial', 'Arial Black', 'Courier New', 'Georgia', 'Helvetica', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'system-ui', 'sans-serif', 'serif', 'monospace']
export function brandFontStack(name: string, fallback: string, css?: CSSStyleDeclaration) {
  const variable = name === 'Baloo 2' ? '--font-baloo-2' : name === 'DM Sans' ? '--font-dm-sans'
    : name === 'Archivo' ? '--font-archivo' : name === 'Asap' ? '--font-asap' : ''
  if (variable) {
    const loaded = css ? css.getPropertyValue(variable).trim() : 'var(' + variable + ')'
    if (loaded) return loaded + ', ' + fallback
  }
  if (['system-ui', 'sans-serif', 'serif', 'monospace'].includes(name)) return name
  return name ? `${JSON.stringify(name)}, ${fallback}` : fallback
}

/** The six typographic roles a school can describe. Other schools' fonts fit the same roles. */
export const brandTypeRoleKeys = ['display', 'heading', 'subheading', 'body', 'eyebrow', 'caption'] as const
export type BrandTypeRoleKey = typeof brandTypeRoleKeys[number]
/** Expressive and serious display faces are separate, so one heading face never erases the other. */
export const brandTypeFaces = ['expressive', 'serious', 'body'] as const
export type BrandTypeFace = typeof brandTypeFaces[number]
export type BrandTypeRole = {
  key: BrandTypeRoleKey
  face: BrandTypeFace
  weight: number
  tracking: number
  leading: number
  transform: '' | 'none' | 'uppercase'
  purpose: string
}
export const brandTypeWeights = [300, 400, 500, 600, 700, 800, 900]
export const maxTypeTracking = 0.2
export const minTypeTracking = -0.05
export const maxTypeLeading = 2
export const minTypeLeading = 0.8
export type BrandTypography = {
  kerning: '' | 'normal' | 'none'
  faces: { expressive: string; serious: string; body: string }
  roles: BrandTypeRole[]
}

/** The saved faces, with the pre-typography fields kept as aliases for existing consumers. */
export function brandTypographyFaces(design: Pick<BrandDesign, 'typography' | 'headingFont' | 'bodyFont'>) {
  const faces = design.typography?.faces
  return {
    expressive: (faces?.expressive || design.headingFont || '').trim(),
    serious: (faces?.serious || '').trim(),
    body: (faces?.body || design.bodyFont || '').trim(),
  }
}

/** A compact, model-readable form of the saved typography for generation requests. */
export function brandTypographyDirection(design: BrandDesign) {
  const faces = brandTypographyFaces(design)
  const parts: string[] = []
  if (faces.expressive) parts.push(`expressive display ${faces.expressive}`)
  if (faces.serious) parts.push(`serious display ${faces.serious}`)
  if (faces.body) parts.push(`body ${faces.body}`)
  const kerning = design.typography?.kerning
  const roles = design.typography?.roles ?? []
  const lines: string[] = []
  if (parts.length) lines.push(`Typography: ${parts.join('; ')}${kerning ? `; kerning ${kerning}` : ''}.`)
  if (roles.length) lines.push('Type roles: ' + roles.map(role =>
    `${role.key} ${role.weight}${role.tracking ? `, ${role.tracking}em tracking` : ''}, leading ${role.leading}${role.transform === 'uppercase' ? ', uppercase' : ''}${role.purpose ? ` (${role.purpose})` : ''}`
  ).join('; ') + '.')
  return lines.join(' ')
}

/** Programme color shares and their application notes, stated as creative guidance. */
export function brandPaletteDirection(design: BrandDesign) {
  const palettes = (design.palettes ?? []).filter(palette => (palette.roles ?? []).length > 0)
  if (!palettes.length) return ''
  return 'Color distribution is creative guidance for how much of the artwork each color occupies: ' + palettes.map(palette => {
    const name = palette.name || palette.program || 'Palette'
    const program = palette.name && palette.program ? ` (${palette.program})` : ''
    return `${name}${program}: ${(palette.roles ?? []).map(role =>
      `${role.key} ${role.color} ${role.pct}%${role.application ? ` for ${role.application}` : ''}`).join(', ')}`
  }).join('. ') + '.'
}

export function brandTypeRole(design: Pick<BrandDesign, 'typography'>, key: BrandTypeRoleKey) {
  return design.typography?.roles.find(role => role.key === key)
}

export type BrandPaletteColor = { name: string; hex: string }
export const maxBrandPalettes = 12
export const minPaletteColors = 3
export const maxPaletteColors = 5
/** Named color jobs inside one programme palette, with a share of the page and how to apply it. */
export const brandPaletteRoleKeys = ['dominant', 'secondary', 'secondary2', 'accent', 'accent2'] as const
export type BrandPaletteRoleKey = typeof brandPaletteRoleKeys[number]
export type BrandPaletteRole = { key: BrandPaletteRoleKey; color: string; pct: number; application: string }
export type BrandPalette = { name: string; program: string; colors: string[]; roles?: BrandPaletteRole[] }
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
  palettes: [] as BrandPalette[],
  fontLinks: [] as { kind: 'google' | 'adobe'; url: string; family: string }[],
  typography: {
    kerning: '' as '' | 'normal' | 'none',
    faces: { expressive: '', serious: '', body: '' },
    roles: [] as BrandTypeRole[],
  } as BrandTypography,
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

/** What a renderer needs to follow the school's shared brand. */
export type BrandRenderContext = {
  design: BrandDesign
  voice: string
  writingExamples: string
  guidelines: string
  logos: { onWhite: string; onDark: string }
  typeDirection: string
  paletteDirection: string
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
  const fontLinks = input.fontLinks ?? []
  if (!Array.isArray(fontLinks) || fontLinks.length > 10) throw new Error('Add up to ten font links.')
  design.fontLinks = fontLinks.map((item: unknown) => {
    const entry = item as { kind?: string; url?: string; family?: string } | null
    if (entry?.kind !== 'google' && entry?.kind !== 'adobe') throw new Error('Choose a font source.')
    const link = parseBrandFontLink(textField(entry?.url, 2048, 'Font link'))
    if (link.kind !== entry.kind) throw new Error('The font link must match its source.')
    return { ...link, family: link.family || textField(entry?.family ?? '', 100, 'Font family') }
  })
  const typographyInput = input.typography
  if (typographyInput !== undefined && (!typographyInput || typeof typographyInput !== 'object' || Array.isArray(typographyInput))) {
    throw new Error('Enter valid typography.')
  }
  const typography = (typographyInput ?? {}) as Record<string, unknown>
  const facesInput = (typography.faces ?? {}) as Record<string, unknown>
  if (typography.faces !== undefined && (!typography.faces || typeof typography.faces !== 'object' || Array.isArray(typography.faces))) {
    throw new Error('Enter valid typography faces.')
  }
  const kerning = typography.kerning ?? ''
  if (kerning !== '' && kerning !== 'normal' && kerning !== 'none') throw new Error('Choose normal or no kerning.')
  const faces = {
    expressive: textField(facesInput.expressive ?? '', 100, 'Expressive display font'),
    serious: textField(facesInput.serious ?? '', 100, 'Serious display font'),
    body: textField(facesInput.body ?? '', 100, 'Body font'),
  }
  // Before typography existed, headingFont was the display face. Both shapes must keep working.
  if (!faces.expressive && design.headingFont) faces.expressive = design.headingFont
  if (!faces.body && design.bodyFont) faces.body = design.bodyFont
  const rolesInput = typography.roles ?? []
  if (!Array.isArray(rolesInput) || rolesInput.length > brandTypeRoleKeys.length) throw new Error('Use up to six typography roles.')
  const roleKeys = new Set<string>()
  design.typography = {
    kerning,
    faces,
    roles: rolesInput.map((item: unknown) => {
      const entry = item as Partial<BrandTypeRole> | null
      const key = entry?.key
      if (typeof key !== 'string' || !brandTypeRoleKeys.includes(key as BrandTypeRoleKey)) throw new Error('Choose a typography role.')
      if (roleKeys.has(key)) throw new Error('Choose each typography role once.')
      roleKeys.add(key)
      const face = entry?.face ?? 'body'
      if (!brandTypeFaces.includes(face as BrandTypeFace)) throw new Error('Choose a face for each typography role.')
      const weight = entry?.weight ?? 700
      if (typeof weight !== 'number' || !Number.isInteger(weight) || weight < 300 || weight > 900 || weight % 100) {
        throw new Error('Choose a supported weight for each typography role.')
      }
      const tracking = entry?.tracking ?? 0
      if (typeof tracking !== 'number' || !Number.isFinite(tracking) || tracking < minTypeTracking || tracking > maxTypeTracking) {
        throw new Error(`Use tracking between ${minTypeTracking} and ${maxTypeTracking} em.`)
      }
      const leading = entry?.leading ?? 1
      if (typeof leading !== 'number' || !Number.isFinite(leading) || leading < minTypeLeading || leading > maxTypeLeading) {
        throw new Error(`Use leading between ${minTypeLeading} and ${maxTypeLeading}.`)
      }
      const transform = entry?.transform ?? ''
      if (transform !== '' && transform !== 'none' && transform !== 'uppercase') throw new Error('Choose a capitalisation for each typography role.')
      return { key, face, weight, tracking, leading, transform, purpose: textField(entry?.purpose ?? '', 200, 'Type role use') }
    }),
  }
  // The earlier fields stay as aliases for existing renderers; the serious face is never merged into them.
  if (faces.expressive) design.headingFont = faces.expressive
  if (faces.body) design.bodyFont = faces.body
  design.layoutRules = textField(input.layoutRules, 10000, 'Visual guidelines')
  design.voiceExamples = textField(input.voiceExamples, 10000, 'Writing examples')
  const extras = input.extraColors ?? []
  if (!Array.isArray(extras)) throw new Error('Colors must be a list.')
  design.extraColors = extras.map((item: unknown) => {
    const entry = item as Partial<BrandPaletteColor> | null
    const name = textField(entry?.name, 40, 'Color name')
    const hex = textField(entry?.hex, 7, 'Color').toUpperCase()
    if (!name || !brandColorPattern.test(hex)) throw new Error('Give each additional color a name and a six-digit hex code.')
    return { name, hex }
  })
  const palettes = input.palettes ?? []
  if (!Array.isArray(palettes) || palettes.length > maxBrandPalettes) throw new Error(`Use up to ${maxBrandPalettes} color palettes.`)
  design.palettes = palettes.map((item: unknown) => {
    const entry = item as Partial<BrandPalette> | null
    const name = textField(entry?.name, 40, 'Palette name')
    const program = textField(entry?.program ?? '', 40, 'Program')
    if (!name) throw new Error('Give each color palette a name.')
    // Palettes saved before color roles existed keep their plain color list.
    if (entry?.roles === undefined) {
      const colors = Array.isArray(entry?.colors) ? entry.colors : []
      if (colors.length < minPaletteColors || colors.length > maxPaletteColors) throw new Error(`Use between ${minPaletteColors} and ${maxPaletteColors} colors in a palette.`)
      return { name, program, colors: colors.map((color: unknown) => {
        const hex = textField(color, 7, `${name} color`).toUpperCase()
        if (!brandColorPattern.test(hex)) throw new Error('Palette colors must be six-digit hex codes, such as #17324D.')
        return hex
      }) }
    }
    const roleInput = entry.roles
    if (!Array.isArray(roleInput) || roleInput.length < minPaletteColors || roleInput.length > maxPaletteColors) {
      throw new Error(`Use between ${minPaletteColors} and ${maxPaletteColors} color roles in a palette.`)
    }
    const roleKeys = new Set<string>()
    const roles = roleInput.map((value: unknown) => {
      const role = value as Partial<BrandPaletteRole> | null
      const key = role?.key
      if (typeof key !== 'string' || !brandPaletteRoleKeys.includes(key as BrandPaletteRoleKey)) throw new Error('Choose a color role.')
      if (roleKeys.has(key)) throw new Error('Choose each color role once.')
      roleKeys.add(key)
      const hex = textField(role?.color, 7, `${name} color`).toUpperCase()
      if (!brandColorPattern.test(hex)) throw new Error('Palette colors must be six-digit hex codes, such as #17324D.')
      const pct = role?.pct ?? 0
      if (typeof pct !== 'number' || !Number.isInteger(pct) || pct < 0 || pct > 100) throw new Error(`Use a whole percentage from 0 to 100 in ${name}.`)
      return { key, color: hex, pct, application: textField(role?.application ?? '', 120, 'Color role use') }
    })
    const total = roles.reduce((sum, role) => sum + role.pct, 0)
    // A complete distribution must add up; palettes without shares stay valid.
    if (roles.some(role => role.pct > 0) && total !== 100) throw new Error(`Color role percentages in ${name} must add up to 100%.`)
    return { name, program, roles, colors: roles.map(role => role.color) }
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

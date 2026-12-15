import { brandTypographyFaces, maxBrandPalettes, maxPaletteColors, minPaletteColors, type BrandDesign, type BrandTypeRole } from '@/lib/brand-portal'
import type { BrandFontLink } from '@/lib/brand-fonts'

export type WebsiteIdentity = {
  url: string
  canEmbed: boolean
  colors: string[]
  heading: string
  body: string
  fontLinks?: BrandFontLink[]
  roles?: BrandTypeRole[]
  logos?: { url: string; label: string }[]
  layoutRules?: string
  warnings?: string[]
}

/** Import only detected values. Filling gaps is the default; replacement requires an explicit choice. */
export function applyWebsiteIdentity(current: BrandDesign, identity: WebsiteIdentity, replace = false): BrandDesign {
  const next: BrandDesign = { ...current, extraColors: [...current.extraColors], palettes: [...current.palettes] }
  next.website = identity.url
  const keys = ['primaryColor', 'secondaryColor', 'accentColor'] as const
  for (const [index, key] of keys.entries()) if (identity.colors[index] && (replace || !next[key])) next[key] = identity.colors[index].toUpperCase()
  const existing = new Set([...keys.map(key => next[key]), ...next.extraColors.map(color => color.hex)])
  const additions = identity.colors.slice(3).filter(hex => !existing.has(hex))
  next.extraColors = [...next.extraColors, ...additions.map((hex, index) => ({ name: `Website color ${index + 1}`, hex }))]
  const faces = brandTypographyFaces(current)
  const useHeading = !!identity.heading && (replace || !faces.expressive)
  const useBody = !!identity.body && (replace || !faces.body)
  next.typography = { ...current.typography, faces: {
    ...faces, expressive: useHeading ? identity.heading : faces.expressive, body: useBody ? identity.body : faces.body,
  }, roles: [...(current.typography?.roles ?? [])] }
  next.headingFont = next.typography.faces.expressive
  next.bodyFont = next.typography.faces.body
  for (const role of identity.roles ?? []) {
    if ((role.face === 'expressive' && !useHeading) || (role.face === 'body' && !useBody)) continue
    const index = next.typography.roles.findIndex(saved => saved.key === role.key)
    if (index < 0) next.typography.roles.push(role)
    else if (replace) next.typography.roles[index] = role
  }
  next.fontLinks = [...(current.fontLinks ?? [])]
  for (const link of identity.fontLinks ?? []) if (next.fontLinks.length < 10 && !next.fontLinks.some(saved => saved.url === link.url)) next.fontLinks.push(link)
  if (identity.layoutRules && (replace || !next.layoutRules)) next.layoutRules = identity.layoutRules
  if (identity.colors.length >= minPaletteColors) {
    const index = next.palettes.findIndex(palette => palette.name === 'Website' && !palette.program)
    const palette = { name: 'Website', program: '', colors: identity.colors.slice(0, maxPaletteColors) }
    if (index >= 0 && replace) next.palettes[index] = palette
    else if (index < 0 && next.palettes.length < maxBrandPalettes) next.palettes.push(palette)
  }
  return next
}
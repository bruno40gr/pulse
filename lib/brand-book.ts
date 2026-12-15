import { brandColorFields, brandColorPattern, type BrandDesign, type BrandPalette, type BrandPaletteRoleKey, type BrandTypeRoleKey } from './brand-portal'

/** Plain labels for the six type roles and the five colour roles. */
export const typeRoleLabels: Record<BrandTypeRoleKey, string> = {
  display: 'Display', heading: 'Heading', subheading: 'Subheading', body: 'Body', eyebrow: 'Eyebrow', caption: 'Caption',
}
export const paletteRoleLabels: Record<BrandPaletteRoleKey, string> = {
  dominant: 'Dominant', secondary: 'Secondary', secondary2: 'Secondary 2', accent: 'Accent', accent2: 'Accent 2',
}
export const paletteRoleLabel = (key: string) => paletteRoleLabels[key as BrandPaletteRoleKey] ?? key
export const typeRoleLabel = (key: string) => typeRoleLabels[key as BrandTypeRoleKey] ?? key

/** A phrase that shows the role's job, not invented brand copy. */
export function typeRoleSample(key: string) {
  switch (key) {
    case 'eyebrow': return 'EARLY CHILDHOOD PROGRAM'
    case 'caption': return 'Photo caption line'
    case 'body': return 'Make music, meet new friends and discover what you’re capable of.'
    case 'subheading': return 'A supporting line under the headline'
    default: return 'JOIN THE BAND'
  }
}

/** Palette strips show shares when they are saved, and equal colours otherwise. */
export function paletteStrip(palette: BrandPalette) {
  const roles = palette.roles ?? []
  if (roles.length) return roles.map(role => ({ hex: role.color, share: role.pct || 1 }))
  return paletteColors(palette).map(hex => ({ hex, share: 1 }))
}


/** Every named colour the school has saved, fixed roles first, then additional colours. */
export type BrandColorEntry = { key: string; name: string; hex: string; role: 'primary' | 'secondary' | 'accent' | 'extra' }

export function brandColors(design: Pick<BrandDesign, 'primaryColor' | 'secondaryColor' | 'accentColor' | 'extraColors'>): BrandColorEntry[] {
  const fixed = brandColorFields.map(({ key, label }) => ({
    key, name: label.replace(' color', ''), hex: design[key], role: key.replace('Color', '') as BrandColorEntry['role'],
  }))
  const extras = (design.extraColors ?? []).map((color, index) => ({
    key: `extra-${index}`, name: color.name || `Color ${index + 4}`, hex: color.hex, role: 'extra' as const,
  }))
  return [...fixed, ...extras]
}

/** Colours fit to show. An unfinished extra colour is left for the editor, not the book. */
export function visibleBrandColors(design: Parameters<typeof brandColors>[0]) {
  return brandColors(design).filter(color => brandColorPattern.test(color.hex.trim()))
}

/** A palette strip shows only saved colours, in order, with no gaps. */
export function paletteColors(palette: BrandPalette) {
  return palette.colors.map(color => color.trim()).filter(color => brandColorPattern.test(color))
}

export function namedPalettes(design: Pick<BrandDesign, 'palettes'>) {
  return (design.palettes ?? []).filter(palette => palette.name.trim() || paletteColors(palette).length)
}

export type WritingExamples = { comparisons: { instead: string; say: string }[]; examples: string[] }

export type BrandWriting = { voice: string; text: string; source: string; examples: string }

/**
 * Approved writing examples stay one example per line. A line written as
 * `Instead of | We say` becomes a comparison row; everything else stays an example.
 */
export function writingExamples(source: string): WritingExamples {
  const comparisons: { instead: string; say: string }[] = []
  const examples: string[] = []
  for (const raw of String(source ?? '').split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-*·•]\s+/, '')
    if (!line) continue
    const parts = line.split(/\s+\|\s+/)
    if (parts.length >= 2 && parts[0].trim() && parts[1].trim()) {
      comparisons.push({ instead: parts[0].trim(), say: parts.slice(1).join(' | ').trim() })
    } else examples.push(line)
  }
  return { comparisons, examples }
}

export type SourceRow = { id: 'writing' | 'visual'; name: string; kind: string; detail?: string; href?: string }

/** `https://github.com/owner/repo/blob/ref/path/to/file.md` → its parts. */
export function githubSource(url: string) {
  const match = String(url ?? '').trim().match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|tree)\/([^/]+)\/(.+)$/i)
  if (!match) return null
  const [, owner, repo, ref, path] = match
  return { owner, repo, ref, path, href: `https://github.com/${owner}/${repo}/blob/${ref}/${path}`, name: path.split('/').pop() || path }
}

const host = (url: string) => {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url }
}

/** Where the saved writing guidance came from, using only stored provenance. */
export function writingSourceRow(source: string): SourceRow | null {
  const value = String(source ?? '').trim()
  if (!value) return null
  const github = githubSource(value)
  if (github) return { id: 'writing', name: github.name, kind: 'GitHub', detail: `${github.owner}/${github.repo}/${github.path}`, href: github.href }
  if (/^https?:\/\//i.test(value)) return { id: 'writing', name: host(value), kind: 'Website', detail: value, href: value }
  if (/^pasted text$/i.test(value)) return { id: 'writing', name: 'Pasted text', kind: 'Pasted' }
  if (/\.(md|markdown|txt)$/i.test(value)) return { id: 'writing', name: value, kind: 'Uploaded document' }
  return { id: 'writing', name: value, kind: 'Text' }
}

/** The visual identity's own source, when the school recorded one. */
export function visualSourceRow(design: Pick<BrandDesign, 'website'>): SourceRow | null {
  const value = String(design.website ?? '').trim()
  if (!value) return null
  return { id: 'visual', name: host(value), kind: 'Website', detail: value, href: value }
}

export function sourceRows(writing: { source: string }, design: Pick<BrandDesign, 'website'>) {
  return [writingSourceRow(writing.source), visualSourceRow(design)].filter((row): row is SourceRow => !!row)
}

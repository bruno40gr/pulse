import { eventThemes, type EventTheme } from './content-studio'
import { parseFlyerDirection, type FlyerDirection } from './flyer-direction'

export type FlyerSuggestion = { headline: string; supportingText: string; designId: EventTheme; direction?: FlyerDirection }

export function flyerSuggestion(input: unknown): FlyerSuggestion {
  if (!input || typeof input !== 'object') throw new Error('No flyer suggestion was returned.')
  const { headline, supportingText, designId, direction } = input as Record<string, unknown>
  const design = eventThemes.find(theme => theme.id === designId)
  if (!design || typeof headline !== 'string' || !headline.trim() || headline.length > 100 ||
      typeof supportingText !== 'string' || supportingText.length > 240) throw new Error('The suggestion did not fit the flyer.')
  return {
    headline: headline.trim(), supportingText: supportingText.trim(), designId: design.id,
    ...(direction === undefined ? {} : { direction: parseFlyerDirection(direction) }),
  }
}

export const flyerRequestUrl = (tenant: string) => `/api/website-content/flyer?tenant=${encodeURIComponent(tenant)}`

export const flyerUsageUrl = (tenant: string) => `/api/website-content/flyer/usage?tenant=${encodeURIComponent(tenant)}`

function flyerLuminance(hex: string) {
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
  const [r, g, b] = channels.map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function flyerContrast(hex: string) {
  return flyerLuminance(hex) > 0.179 ? '#000000' : '#FFFFFF'
}

export function contrastRatio(a: string, b: string) {
  const values = [flyerLuminance(a), flyerLuminance(b)]
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)
}

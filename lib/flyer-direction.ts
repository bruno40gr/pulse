export const flyerDirectionOptions = {
  composition: ['standard', 'photo-led'],
  panel: ['brand', 'light', 'dark'],
  headline: ['plain', 'accent-last-line'],
  cta: ['inline', 'band'],
} as const

export type FlyerDirection = {
  [Key in keyof typeof flyerDirectionOptions]: typeof flyerDirectionOptions[Key][number]
}

export const defaultFlyerDirection: FlyerDirection = {
  composition: 'standard', panel: 'brand', headline: 'plain', cta: 'inline',
}

export const defaultFlyerStyle = 50

/** Named art-style and spacing choices instead of free-range sliders. */
export const flyerStylePresets = [
  { id: 'straight', label: 'Straight', value: 0 },
  { id: 'balanced', label: 'Balanced', value: defaultFlyerStyle },
  { id: 'playful', label: 'Playful', value: 100 },
] as const

export const flyerSpacingPresets = [
  { id: 'tight', label: 'Tighter', typography: { lineSpacing: 92, letterSpacing: -1, textGap: 78 } },
  { id: 'balanced', label: 'Balanced', typography: { lineSpacing: 100, letterSpacing: 0, textGap: 100 } },
  { id: 'wide', label: 'Airier', typography: { lineSpacing: 116, letterSpacing: 2, textGap: 140 } },
] as const

export function parseFlyerStyle(input: unknown): number {
  if (typeof input !== 'number' || !Number.isInteger(input) || input < 0 || input > 100) {
    throw new Error('Choose an art style between 0 and 100.')
  }
  return input
}

export const flyerTypeControls = {
  lineSpacing: { label: 'Headline line spacing (%)', min: 80, max: 160, initial: 100 },
  letterSpacing: { label: 'Headline letter spacing (%)', min: -5, max: 15, initial: 0 },
  textGap: { label: 'Space between text blocks (%)', min: 30, max: 220, initial: 100 },
} as const

export type FlyerTypography = Partial<Record<keyof typeof flyerTypeControls, number>>

export function parseFlyerTypography(input: unknown): FlyerTypography {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Choose valid text spacing.')
  const typography: FlyerTypography = {}
  for (const key of Object.keys(flyerTypeControls) as (keyof FlyerTypography)[]) {
    const value = (input as Record<string, unknown>)[key]
    if (value === undefined) continue
    const { min, max } = flyerTypeControls[key]
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error('Choose valid text spacing.')
    typography[key] = value
  }
  return typography
}

export function parseFlyerDirection(input: unknown): FlyerDirection {
  if (typeof input !== 'object' || !input || Array.isArray(input)) throw new Error('Choose valid flyer styling.')
  const { composition, panel, headline, cta } = input as Record<string, unknown>
  if ((composition !== 'standard' && composition !== 'photo-led') ||
    (panel !== 'brand' && panel !== 'light' && panel !== 'dark') ||
    (headline !== 'plain' && headline !== 'accent-last-line') ||
    (cta !== 'inline' && cta !== 'band')) throw new Error('Choose valid flyer styling.')
  return { composition, panel, headline, cta }
}

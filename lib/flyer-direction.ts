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

export function parseFlyerDirection(input: unknown): FlyerDirection {
  if (typeof input !== 'object' || !input || Array.isArray(input)) throw new Error('Choose valid flyer styling.')
  const { composition, panel, headline, cta } = input as Record<string, unknown>
  if ((composition !== 'standard' && composition !== 'photo-led') ||
    (panel !== 'brand' && panel !== 'light' && panel !== 'dark') ||
    (headline !== 'plain' && headline !== 'accent-last-line') ||
    (cta !== 'inline' && cta !== 'band')) throw new Error('Choose valid flyer styling.')
  return { composition, panel, headline, cta }
}

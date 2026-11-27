import { levelIds, validateDiscount, validateMaterial, type DiscountPolicy, type SetupDiscount, type SetupMaterial, type SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'

export type CatalogueSettings = { version: 1; enabledLevels: string[]; materials: SetupMaterial[]; discounts: SetupDiscount[]; discountPolicy: DiscountPolicy }

/** No seeds or writes on read. Missing legacy settings are distinct from saved empty arrays. */
export function readCatalogueSettings(setup?: Record<string, SetupRecord[]>): CatalogueSettings | null {
  const raw = setup?.school?.[0]?.values.catalogueSettings
  if (!raw) return null
  const value = JSON.parse(raw) as CatalogueSettings
  if (!value || value.version !== 1 || !Array.isArray(value.enabledLevels) || !value.enabledLevels.length || value.enabledLevels.some(id => !levelIds.includes(id)) || new Set(value.enabledLevels).size !== value.enabledLevels.length || !Array.isArray(value.materials) || !Array.isArray(value.discounts) || !['best', 'combine'].includes(value.discountPolicy?.combination) || !['percentage-first', 'fixed-first'].includes(value.discountPolicy?.order)) throw new Error('Saved catalogue settings require review. They have not been replaced with sample data.')
  for (const material of value.materials) if (!material || typeof material.id !== 'string' || !material.id || typeof material.name !== 'string' || typeof material.cost !== 'string' || validateMaterial(material)) throw new Error('Saved material settings require review.')
  for (const discount of value.discounts) if (!discount || typeof discount.id !== 'string' || !discount.id || typeof discount.name !== 'string' || typeof discount.amount !== 'string' || !Array.isArray(discount.conditions) || validateDiscount(discount)) throw new Error('Saved discount settings require review.')
  if (new Set(value.materials.map(item => item.id)).size !== value.materials.length || new Set(value.discounts.map(item => item.id)).size !== value.discounts.length) throw new Error('Saved catalogue identities must be unique.')
  return value
}

/** Existing setup envelope: no new persistence endpoint or implicit import. */
export function withCatalogueSettings(setup: Record<string, SetupRecord[]>, settings: CatalogueSettings, names: Record<string, string>) {
  const school = setup.school?.[0] || { id: 'school', values: { name: '', timezone: '' } }
  const next = { ...setup, school: [{ ...school, values: { ...school.values, ...Object.fromEntries(levelIds.filter(id => names[id] !== undefined).map(id => [id, names[id]])), catalogueSettings: JSON.stringify(settings) } }] }
  readCatalogueSettings(next)
  return next
}
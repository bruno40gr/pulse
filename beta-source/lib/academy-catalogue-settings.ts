import { levelIds, validateDiscount, validateMaterial, type DiscountPolicy, type SetupDiscount, type SetupMaterial, type SetupRecord } from '../app/content-studio-prototype/school-setup/setup-content'

/** Same versioned setup envelope used by the retained release work; no new API. */
export type CatalogueSettings = { version: 1; enabledLevels: string[]; materials: SetupMaterial[]; discounts: SetupDiscount[]; discountPolicy: DiscountPolicy }

/** Missing legacy metadata is distinct from intentionally empty saved libraries. */
export function readCatalogueSettings(setup: Record<string, SetupRecord[]>): CatalogueSettings | null {
  const raw = setup.school?.[0]?.values.catalogueSettings
  if (raw === undefined) return null
  const value = JSON.parse(raw) as CatalogueSettings
  if (!value || value.version !== 1 || !Array.isArray(value.enabledLevels) || !value.enabledLevels.length || value.enabledLevels.some(id => !levelIds.includes(id)) || new Set(value.enabledLevels).size !== value.enabledLevels.length || !Array.isArray(value.materials) || !Array.isArray(value.discounts) || !['best', 'combine'].includes(value.discountPolicy?.combination) || !['percentage-first', 'fixed-first'].includes(value.discountPolicy?.order)) throw new Error('Invalid saved catalogue settings.')
  for (const material of value.materials) {
    if (!material || typeof material.id !== 'string' || !material.id || typeof material.name !== 'string' || typeof material.cost !== 'string' || validateMaterial(material) || ['fileName', 'fileUrl', 'sourceUrl', 'publisher'].some(key => material[key as keyof SetupMaterial] !== undefined && typeof material[key as keyof SetupMaterial] !== 'string')) throw new Error('Invalid saved material settings.')
  }
  for (const discount of value.discounts) {
    if (!discount || typeof discount.id !== 'string' || !discount.id || typeof discount.name !== 'string' || typeof discount.amount !== 'string' || !Array.isArray(discount.conditions) || discount.conditions.some(condition => !condition || typeof condition.id !== 'string' || typeof condition.value !== 'string') || validateDiscount(discount)) throw new Error('Invalid saved discount settings.')
  }
  if (new Set(value.materials.map(item => item.id)).size !== value.materials.length || new Set(value.discounts.map(item => item.id)).size !== value.discounts.length) throw new Error('Duplicate saved catalogue identities.')
  return value
}

/** Preserve every school record and unrelated field; only explicit saves call this. */
export function withCatalogueSettings(setup: Record<string, SetupRecord[]>, settings: CatalogueSettings, names: Record<string, string>) {
  const school = setup.school?.[0] || { id: 'school', values: {} }
  // Editors reconstruct the known settings. Keep saved extension metadata while
  // allowing their explicit values (including empty libraries) to replace ours.
  const previous = readCatalogueSettings(setup)
  const catalogue = { ...previous, ...settings, discountPolicy: { ...previous?.discountPolicy, ...settings.discountPolicy } }
  const next = { ...setup, school: [{ ...school, values: { ...school.values, ...Object.fromEntries(levelIds.filter(id => names[id] !== undefined).map(id => [id, names[id]])), catalogueSettings: JSON.stringify(catalogue) } }, ...(setup.school || []).slice(1)] }
  readCatalogueSettings(next)
  return next
}
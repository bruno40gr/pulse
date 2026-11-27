import { levelIds, validateDiscount, validateMaterial, type DiscountPolicy, type SetupDiscount, type SetupMaterial, type SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'

export type CatalogueSettings = { version: 1; enabledLevels: string[]; materials: SetupMaterial[]; discounts: SetupDiscount[]; discountPolicy: DiscountPolicy }
// Fits the existing 2 MB account-save envelope; larger files need managed storage.
export const cataloguePdfLimit = 512 * 1024
export function materialAttachmentError(material: SetupMaterial): string | null {
  if (['fileName', 'fileUrl', 'sourceUrl', 'publisher'].some(key => material[key as keyof SetupMaterial] !== undefined && typeof material[key as keyof SetupMaterial] !== 'string')) return 'Invalid material metadata.'
  if (material.fileUrl) {
    if (!material.fileName?.toLowerCase().endsWith('.pdf') || !/^data:application\/pdf;base64,[A-Za-z0-9+/]*={0,2}$/.test(material.fileUrl)) return 'Material attachments must be embedded PDFs with a PDF filename.'
    const encoded = material.fileUrl.slice('data:application/pdf;base64,'.length)
    if (encoded.length % 4 || !encoded.startsWith('JVBERi0')) return 'The attachment is not a valid PDF payload.'
    if (encoded.length * 3 / 4 > cataloguePdfLimit + 2) return 'Use a PDF under 512 KB for school account settings.'
  } else if (material.fileName) return 'A material filename requires its PDF attachment.'
  if (material.sourceUrl) {
    try { const url = new URL(material.sourceUrl); if (url.protocol !== 'https:' || url.username || url.password) return 'Material source links must use HTTPS without embedded credentials.' } catch { return 'Invalid material source link.' }
  }
  return null
}

/** No seeds or writes on read. Missing legacy settings are distinct from saved empty arrays. */
export function readCatalogueSettings(setup?: Record<string, SetupRecord[]>): CatalogueSettings | null {
  const raw = setup?.school?.[0]?.values.catalogueSettings
  if (!raw) return null
  if (raw.length > 1_500_000) throw new Error('Saved catalogue settings exceed the account envelope. Review attachment sizes.')
  const value = JSON.parse(raw) as CatalogueSettings
  if (!value || value.version !== 1 || !Array.isArray(value.enabledLevels) || !value.enabledLevels.length || value.enabledLevels.some(id => !levelIds.includes(id)) || new Set(value.enabledLevels).size !== value.enabledLevels.length || !Array.isArray(value.materials) || !Array.isArray(value.discounts) || !['best', 'combine'].includes(value.discountPolicy?.combination) || !['percentage-first', 'fixed-first'].includes(value.discountPolicy?.order)) throw new Error('Saved catalogue settings require review. They have not been replaced with sample data.')
  for (const material of value.materials) if (!material || Object.keys(material).some(key => !['id', 'name', 'cost', 'fileName', 'fileUrl', 'sourceUrl', 'publisher'].includes(key)) || typeof material.id !== 'string' || !material.id || typeof material.name !== 'string' || typeof material.cost !== 'string' || !Number.isFinite(Number(material.cost)) || validateMaterial(material) || materialAttachmentError(material)) throw new Error('Saved material settings require review.')
  for (const discount of value.discounts) if (!discount || Object.keys(discount).some(key => !['id', 'name', 'amount', 'unit', 'match', 'conditions', 'startsOn', 'endsOn'].includes(key)) || typeof discount.id !== 'string' || !discount.id || typeof discount.name !== 'string' || typeof discount.amount !== 'string' || !Array.isArray(discount.conditions) || discount.conditions.some(condition => !condition || Object.keys(condition).some(key => !['id', 'field', 'comparison', 'value'].includes(key)) || typeof condition.id !== 'string' || typeof condition.value !== 'string') || validateDiscount(discount)) throw new Error('Saved discount settings require review.')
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
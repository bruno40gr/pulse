import type { SetupMaterial, SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { readCatalogueSettings } from '@/lib/school-catalogue-settings'

export type CatalogueSource = { kind: 'browser-local' | 'browser-session' | 'school-account'; setup: Record<string, SetupRecord[]> }

/** Read only: unlike workspace loading this never migrates, upgrades or writes storage. */
export function readBrowserCatalogueSource(local: Pick<Storage, 'getItem'>, session: Pick<Storage, 'getItem'>): CatalogueSource {
  const durable = local.getItem('odeon:app-sample:v2')
  const raw = durable || session.getItem('odeon:app-sample:v2')
  if (!raw) throw new Error('No saved browser catalogue was found. Keep this page open; no storage was changed.')
  let parsed: unknown
  try { parsed = JSON.parse(raw) }
  catch { throw new Error('Your saved school setup could not be read. No download was created and your saved data was not changed.') }
  const setup = (parsed as { setup?: Record<string, SetupRecord[]> } | null)?.setup
  if (!setup || !['school', 'services', 'plans'].every(key => Array.isArray(setup[key]))) throw new Error('The saved browser catalogue requires review. No storage was changed.')
  return { kind: durable ? 'browser-local' : 'browser-session', setup }
}

/** Catalogue only: never include contacts, learners, staff profiles or lessons. */
export function schoolCatalogueBackup(setup: Record<string, SetupRecord[]>, levelNames: Record<string, string>, enabledLevels: string[], materials: SetupMaterial[], exportedAt = new Date().toISOString(), source?: CatalogueSource) {
  const saved = source?.setup
  const settings = saved ? readCatalogueSettings(saved) : null
  const backup = {
    version: 2,
    kind: 'school_catalogue_backup',
    exported_at: exportedAt,
    requires_owner_review: true,
    provenance: {
      displayed_catalogue: 'current-page-snapshot-not-proof-of-persistence',
      material_library: 'session-only-may-include-generated-sample-defaults',
      enabled_levels: 'session-only-not-proof-of-persistence',
      saved_source: source?.kind || 'not-provided',
      saved_settings: settings ? 'explicitly-persisted-catalogue-settings-v1' : 'legacy-settings-not-persisted',
    },
    limitations: [
      'The displayed catalogue may contain sample upgrades or draft changes. Review saved_catalogue separately.',
      'Legacy standalone material-library edits and enabled-level choices were not persisted by the existing page. Unrecoverable prior-session edits cannot be reconstructed.',
      'Material references do not prove that the referenced files or library records were saved. No automatic import is supported.',
    ],
    saved_catalogue: saved ? {
      school: { name: saved.school?.[0]?.values.name || '', timezone: saved.school?.[0]?.values.timezone || '' },
      level_names: Object.fromEntries(Object.entries(saved.school?.[0]?.values || {}).filter(([key]) => /^level\d+$/.test(key))),
      services: saved.services || [],
      plans: saved.plans || [],
      settings,
      scheduling: (saved.policies || []).map(record => ({ id: record.id, values: Object.fromEntries(Object.entries(record.values).filter(([key]) => ['maxTeachingGap', 'teachingBeforeBreak', 'restBreakMinutes', 'publicFrom', 'publicTo', 'publicBooking'].includes(key))) })),
    } : null,
    school: { name: setup.school?.[0]?.values.name || '', timezone: setup.school?.[0]?.values.timezone || '' },
    level_names: levelNames,
    enabled_levels: enabledLevels,
    services: setup.services || [],
    plans: setup.plans || [],
    materials,
  }
  return JSON.parse(JSON.stringify(backup)) as typeof backup
}
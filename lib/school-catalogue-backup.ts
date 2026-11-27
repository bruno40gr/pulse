import type { SetupMaterial, SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'

/** Catalogue only: never include contacts, learners, staff profiles or lessons. */
export function schoolCatalogueBackup(setup: Record<string, SetupRecord[]>, levelNames: Record<string, string>, enabledLevels: string[], materials: SetupMaterial[], exportedAt = new Date().toISOString()) {
  const backup = {
    version: 1,
    kind: 'school_catalogue_backup',
    exported_at: exportedAt,
    requires_owner_review: true,
    school: { name: setup.school?.[0]?.values.name || '', timezone: setup.school?.[0]?.values.timezone || '' },
    level_names: levelNames,
    enabled_levels: enabledLevels,
    services: setup.services || [],
    plans: setup.plans || [],
    materials,
  }
  return JSON.parse(JSON.stringify(backup)) as typeof backup
}
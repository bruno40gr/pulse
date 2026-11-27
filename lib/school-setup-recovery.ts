import { setupAreas, type SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'

/** Manual recovery copy of account settings only, never a saved-account receipt. */
export function schoolSetupRecovery(tenant: string, revision: number, setup: Record<string, SetupRecord[]>, exportedAt = new Date().toISOString()) {
  return JSON.parse(JSON.stringify({
    version: 1,
    kind: 'school_setup_recovery',
    exported_at: exportedAt,
    school_account: tenant,
    last_known_saved_revision: revision,
    save_status: 'unconfirmed',
    requires_owner_review: true,
    instructions: 'Keep this file private. It contains school settings and may include contact details. Compare it with the saved account before making changes. This file does not confirm a save and is not automatically imported.',
    setup: Object.fromEntries([...new Set([...setupAreas.map(area => area.id), 'calendarPolicy'])].filter(key => Array.isArray(setup[key])).map(key => [key, setup[key]])),
  })) as {
    version: number; kind: string; exported_at: string; school_account: string
    last_known_saved_revision: number; save_status: string; requires_owner_review: boolean
    instructions: string; setup: Record<string, SetupRecord[]>
  }
}
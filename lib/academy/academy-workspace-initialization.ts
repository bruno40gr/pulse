import { createSetupData } from '@/components/academy/content-studio-prototype/school-setup/setup-content'
import { withCatalogueSettings } from './academy-catalogue-settings'
import type { AcademyWorkspaceState } from './academy-workspace-storage'

/** Unsaved onboarding draft only. No account write, fictional records or policy. */
export function createSchoolOnboardingWorkspace(): AcademyWorkspaceState {
  return {
    setup: withCatalogueSettings(createSetupData('new'), {
      version: 1, enabledLevels: ['level1', 'level2', 'level3'],
      materials: [], discounts: [], discountPolicy: { combination: 'best', order: 'percentage-first' },
    }, {}),
    snapshot: {
      data: { demoSchool: false, students: [], accounts: [], lessons: [], cards: [], invoices: [] },
      makeups: { items: [], absences: [] },
    },
  }
}
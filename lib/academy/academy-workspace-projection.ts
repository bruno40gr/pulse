import { withPackagedOfferings } from '@/components/academy/content-studio-prototype/school-setup/setup-content'
import type { AcademyWorkspaceState } from './academy-workspace-storage'

/** Keep legacy display defaults separate from reviewed, persisted school settings. */
export function createAcademyWorkspaceProjection(saved: AcademyWorkspaceState) {
  // Capture both sides: later caller mutations must not redefine the loaded baseline.
  const baseline: AcademyWorkspaceState = JSON.parse(JSON.stringify(saved))
  const displayed = withPackagedOfferings(baseline.setup)
  const projected = ['groupTypes', 'eventTypes'].filter(key => JSON.stringify(displayed[key]) !== JSON.stringify(baseline.setup[key]))
  const displayValues = new Map(projected.map(key => [key, JSON.stringify(displayed[key])]))
  return {
    state: JSON.parse(JSON.stringify({ ...baseline, setup: displayed })) as AcademyWorkspaceState,
    persist(current: AcademyWorkspaceState): AcademyWorkspaceState {
      const setup = { ...current.setup }
      for (const key of projected) {
        if (!displayValues.has(key) || JSON.stringify(setup[key]) !== displayValues.get(key)) continue
        if (Object.hasOwn(baseline.setup, key)) setup[key] = JSON.parse(JSON.stringify(baseline.setup[key]))
        else delete setup[key]
      }
      // The original host reconstructs { snapshot, setup } on every save. Keep
      // saved root metadata it does not edit rather than silently deleting it.
      return { ...JSON.parse(JSON.stringify(baseline)), ...current, setup }
    },
    acknowledge(persisted: AcademyWorkspaceState) {
      // Once an explicit offering edit is saved, returning to its original display
      // values is a real edit too, not permission to restore the old missing value.
      for (const key of projected) {
        if (JSON.stringify(persisted.setup[key]) !== JSON.stringify(baseline.setup[key])) displayValues.delete(key)
      }
    },
  }
}
import { levelIds, validateTeacherExceptions, type SetupRecord } from '@/lib/school-setup-content'
import { administrativeDutiesError } from '@/lib/administrative-time-duties'

export const staffWorkFields = ['assignments', 'serviceIds', 'service', 'levelIds', 'location', 'locationIds', 'availability', 'availabilityWeeks', 'availabilityOverrides', 'timeOff', 'canPerformAdmin', 'adminResponsibilityIds', 'waivesRestBreaks', 'waivesMealBreaks'] as const
export function staffWorkSettingsError(values: Record<string, string>, setup: Record<string, SetupRecord[]>, previous: Record<string, string> = {}): string | null {
  if (values.canPerformAdmin !== undefined && !['yes', 'no'].includes(values.canPerformAdmin)) return 'Choose whether this staff member can be scheduled for administrative time.'
  // A break preference is the teacher's own answer: they take the break, or they do not.
  for (const key of ['waivesRestBreaks', 'waivesMealBreaks'] as const) {
    if (values[key] !== undefined && !['yes', 'no'].includes(values[key])) return 'Choose whether this staff member takes their breaks.'
  }
  const error = validateTeacherExceptions(values)
  if (error) return error
  try {
    if (administrativeDutiesError(setup.adminResponsibilities)) return 'Review the saved administrative duties.'
    if (values.adminResponsibilityIds !== undefined) {
      const ids: unknown = JSON.parse(values.adminResponsibilityIds)
      const saved: unknown = JSON.parse(previous.adminResponsibilityIds || '[]')
      const active = new Set((setup.adminResponsibilities || []).filter(row => row.values.enabled !== 'No').map(row => row.id))
      if (!Array.isArray(ids) || ids.length > 1000 || new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' || !id || !active.has(id) && !(Array.isArray(saved) && saved.includes(id)))) return 'Choose available duties.'
    }
    const services = new Set(setup.services.map(row => row.id))
    const catalogue = setup.school?.[0]?.values.catalogueSettings
    const enabledLevels: unknown = catalogue ? JSON.parse(catalogue).enabledLevels : levelIds
    if (!Array.isArray(enabledLevels) || enabledLevels.some(id => !levelIds.includes(id))) return 'Review the saved curriculum levels.'
    const locations = new Set(setup.locations.map(row => row.id))
    if (values.location && !locations.has(values.location)) return 'Choose an available location.'
    if (values.locationIds) {
      const ids = JSON.parse(values.locationIds)
      if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => !locations.has(id))) return 'Choose available locations.'
    }
    if (values.serviceIds) {
      const ids = JSON.parse(values.serviceIds)
      if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => !services.has(id))) return 'Choose available teaching assignments.'
    }
    if (values.assignments) {
      const assignments = JSON.parse(values.assignments)
      if (!Array.isArray(assignments) || new Set(assignments.map(a => a?.serviceId)).size !== assignments.length || assignments.some(a => !a || !services.has(a.serviceId) || !Number.isInteger(a.maxLevel) || a.maxLevel < 1 || a.maxLevel > levelIds.length || !enabledLevels.includes(levelIds[a.maxLevel - 1]))) return 'Choose valid teaching assignments and levels.'
      if (assignments.some(a => !JSON.parse(values.serviceIds || '[]').includes(a.serviceId))) return 'Review teaching assignments before saving.'
    }
    if (values.availability) {
      const blocks = JSON.parse(values.availability)
      if (!Array.isArray(blocks) || blocks.length > 1000 || blocks.some(b => !b || !Number.isInteger(b.day) || b.day < 0 || b.day > 6 || !Number.isInteger(b.from) || !Number.isInteger(b.to) || b.from < 360 || b.to > 1320 || b.from >= b.to) || blocks.some((b, i) => blocks.some((other, j) => i !== j && b.day === other.day && b.from < other.to && other.from < b.to))) return 'Check weekly availability.'
    }
  } catch { return 'Review staff qualifications and availability.' }
  return null
}
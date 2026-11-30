import type { SetupRecord } from '../app/content-studio-prototype/school-setup/setup-content'

export const administrativeTimeDescription = 'Configure duties for teachers and staff to carry out when they’re not teaching. These duties will be available in the calendar when you schedule administrative time.'

/** Qualifications reference the school catalogue; they never create duties or assignments. */
export function staffDutyOptions(duties: SetupRecord[], selected: string[]) {
  return [
    ...duties.filter(duty => duty.values.enabled !== 'No' || selected.includes(duty.id)).map(duty => ({ value: duty.id, label: duty.values.enabled === 'No' ? `${duty.values.name} (unavailable)` : duty.values.name })),
    ...selected.filter(id => !duties.some(duty => duty.id === id)).map(id => ({ value: id, label: `${id} (unavailable)` })),
  ]
}

/** Validate persisted rows without dropping archived identities or rewriting labels. */
export function administrativeDutiesError(value: unknown): string | null {
  if (value === undefined) return null
  if (!Array.isArray(value) || value.length > 1000) return 'Review administrative duties.'
  const ids = new Set<string>(), names = new Set<string>()
  for (const row of value) {
    if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id) || !row.values || typeof row.values !== 'object' || Array.isArray(row.values) || Object.values(row.values).some(v => typeof v !== 'string') || !row.values.name?.trim() || row.values.enabled !== undefined && !['Yes', 'No'].includes(row.values.enabled)) return 'Review administrative duties.'
    ids.add(row.id)
    if (row.values.enabled !== 'No') {
      const name = row.values.name.trim().toLocaleLowerCase()
      if (names.has(name)) return 'Give each duty a different name.'
      names.add(name)
    }
  }
  return null
}

/** Removal archives saved duties; their IDs and historical booking labels survive. */
export function saveAdministrativeDuties(previous: SetupRecord[], draft: SetupRecord[]): SetupRecord[] {
  if (draft.some(item => !item.id || !item.values.name?.trim()) || new Set(draft.map(item => item.id)).size !== draft.length) throw new Error('Enter a name for each duty, or remove the empty row.')
  const names = draft.map(item => item.values.name.trim().toLocaleLowerCase())
  if (new Set(names).size !== names.length) throw new Error('Give each duty a different name.')
  const active = draft.map(item => ({ ...item, values: { ...item.values, name: item.values.name.trim(), enabled: 'Yes' } }))
  const removed = previous.filter(item => !draft.some(row => row.id === item.id)).map(item => ({ ...item, values: { ...item.values, enabled: 'No' } }))
  return [...active, ...removed]
}
/**
 * How a student on a family account relates to the account holder — one list, one place.
 *
 * Whatever the word, the person is the account holder's dependent: the holder is `Self`,
 * everyone else on the account is a dependent of them. This field is a description staff
 * read, never a branch point; nothing in the app switches on it. It used to exist in five
 * different versions across the panel, leads, the API gate and the database function.
 *
 * Changing this list means changing three things together: here, the API gate that
 * rejects unknown values, and `change_contact_family` in the database, which rejects them
 * too. Otherwise the panel offers a choice the save refuses.
 */
export const DEPENDENT_RELATIONSHIPS = [
  'Child',
  'Spouse',
  'Sibling',
  'Grandchild',
  'Friend',
  'Other',
] as const

/** The holder themselves takes lessons on their own account. */
export const SELF_RELATIONSHIP = 'Self'

export type DependentRelationship = (typeof DEPENDENT_RELATIONSHIPS)[number]

/** Everything the database will accept, including the values older records carry. */
export const SAVED_RELATIONSHIPS = [SELF_RELATIONSHIP, ...DEPENDENT_RELATIONSHIPS, 'Parent', 'Guardian'] as const

/** One spelling for a value that arrived from an older surface, or null when unknown. */
export function normaliseRelationship(value: string | null | undefined): string | null {
  const text = (value || '').trim().toLowerCase().replace(/\s+/g, ' ')
  if (!text) return null
  const match = SAVED_RELATIONSHIPS.find(option => option.toLowerCase() === text)
  if (match) return match
  if (text === 'dependent' || text === 'other responsible adult') return 'Other'
  if (text === 'parent / guardian') return 'Guardian'
  // Dropped from the list, but anything already saved under it stays saveable.
  if (text === 'adopted child') return 'Child'
  return null
}

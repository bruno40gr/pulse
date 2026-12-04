/** Saved relationships for the family accounts being displayed. Display only. */
export type FamilyMemberLink = { account_id: string; relationship: string | null; is_primary: boolean }

/**
 * Group `student_accounts` rows by person so a family row can show the relationship that
 * was actually saved instead of defaulting every dependent to "Child". A row without an
 * account or a person is skipped rather than guessed.
 */
export function familyMemberLinks(rows: Array<{ account_id?: string | null; relationship?: string | null; is_primary?: boolean | null; students?: unknown }>) {
  const links = new Map<string, FamilyMemberLink[]>()
  for (const row of rows) {
    const student = Array.isArray(row.students) ? row.students[0] : row.students
    const personId = (student as { person_id?: string } | undefined)?.person_id
    if (!personId || !row.account_id) continue
    links.set(personId, [...(links.get(personId) || []),
      { account_id: row.account_id, relationship: row.relationship || null, is_primary: row.is_primary === true }])
  }
  return links
}

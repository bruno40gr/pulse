import { groupContactFamilies } from './family-list'
import { contactViewGroups } from './contact-list-views'
import { matchesContactFilters } from './contact-filters'
import { matchesSearchTerm, searchTokens } from './fuzzy-match'
import type { RelationshipBadge } from './contact-relationship'

export type ThinPerson = {
  id: string
  tenant_id: string
  first_name: string
  last_name: string
  email: string | null
  phone: string | null
  custom_fields?: Record<string, unknown>
  account_id?: string | null
  is_student?: boolean
  student_id?: string | null
  account_holder_person_id?: string | null
  account_holder_name?: string | null
  /** The account's own email and phone, shown on the family row, so they must be searchable. */
  account_holder_email?: string | null
  account_holder_phone?: string | null
  account_holders?: { person_id?: string; account_id?: string; name: string | null }[]
  staff_id?: string | null
  client_status?: string | null
  date_of_birth?: string | null
  last_attended?: string | null
  funded?: boolean
  /** Enrolled / Disenrolled / À la carte / Service client, from recorded enrollments. */
  relationship_badges?: RelationshipBadge[]
  profile_enrollments?: { id?: string; service_type?: string | null; instrument?: string | null; session_name?: string | null; plan_name?: string | null; appointment_class_name?: string | null; instructor_person_id?: string | null; instructor?: string | null }[]
}

export type FamilyPageGroup = {
  id: string
  name: string
  parentId: string | null
  memberIds: string[]
  memberNames: Record<string, string>
}

/**
 * One page of families, grouped exactly like the Contacts table groups them, from
 * thin rows only. Callers enrich the page's members afterwards; grouping never
 * needs the whole contact record.
 */
export type FamilyPageOptions = { query?: string; sort?: 'name' | 'name_desc'; status?: string; filters?: Record<string, string>; now?: number }

export function buildFamilyPage(people: ThinPerson[], page: number, pageSize: number, options: FamilyPageOptions | string = {}) {
  const { query = '', sort = 'name', status = '', filters = {}, now = Date.now() } = typeof options === 'string' ? { query: options } : options
  const rows = people.filter(person => person.custom_fields?.verification_fixture !== 'account-claim'
    && (!status || (person.client_status || '').trim() === status.trim()))
  // The table's own matcher runs here too, so a server page and the on-screen
  // filter can never disagree about which people belong.
  const activeFilters = Object.fromEntries(Object.entries(filters).filter(([, value]) => value))
  const filtered = Object.keys(activeFilters).length
    ? rows.filter(person => matchesContactFilters(person as never, activeFilters, now))
    : rows
  // Names are matched with typo tolerance (see lib/fuzzy-match): a family stays
  // findable when a letter is wrong or missing.
  const terms = searchTokens(query)
  const searchText = (person: ThinPerson) => [person.first_name, person.last_name, person.email, person.phone,
    person.account_holder_name, person.account_holder_email, person.account_holder_phone,
    ...(person.account_holders || []).map(holder => holder.name)]
    .filter(Boolean).join(' ')
  // Filters and the search decide which families match — never which people exist. An
  // account holder has no student row, so filtering the rows before grouping deleted the
  // adults from their own family: no parent could be found, the family was headed by a
  // child, and the co-holder disappeared from the list entirely.
  const groups = contactViewGroups(filtered, rows, 'family')
    .map(group => ({ group, matches: terms.length === 0 || terms.every(term => [group.parent, ...group.members].some(member => member && matchesSearchTerm(searchText(member), term))) }))
    .filter(entry => entry.matches)
    .map(({ group }) => group)
    .sort((left, right) => {
      const nameOf = (group: typeof left) => (`${group.parent?.last_name || ''} ${group.parent?.first_name || ''}`.trim()
        || group.holder || '').toLowerCase()
      const comparison = nameOf(left).localeCompare(nameOf(right))
      return sort === 'name_desc' ? -comparison : comparison
    })
  const total = groups.length
  const memberIdsOf = (group: typeof groups[number]) =>
    [...new Set([group.parent?.id, ...group.members.map(member => member.id)].filter((id): id is string => Boolean(id)))]
  // A page's own count reads as the whole result, so the filtered total of people
  // travels with it: "117 of 200 contacts".
  const peopleTotal = groups.reduce((sum, group) => sum + memberIdsOf(group).length, 0)
  const start = Math.max(page - 1, 0) * pageSize
  const pageGroups: FamilyPageGroup[] = groups.slice(start, start + pageSize).map(group => {
    const memberIds = memberIdsOf(group)
    const memberNames = Object.fromEntries([group.parent, ...group.members].filter(Boolean)
      .map(member => [member!.id, `${member!.first_name || ''} ${member!.last_name || ''}`.trim()]))
    return { id: group.id, name: group.parent ? memberNames[group.parent.id] || '' : group.holder || memberNames[memberIds[0]] || '',
      parentId: group.parent?.id ?? null, memberIds, memberNames }
  })
  return { groups: pageGroups, total, people_total: peopleTotal, page, page_size: pageSize }
}

export { groupContactFamilies }

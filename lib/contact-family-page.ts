import { groupContactFamilies } from './family-list'
import { contactViewGroups } from './contact-list-views'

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
  account_holders?: { person_id?: string; account_id?: string; name: string | null }[]
  staff_id?: string | null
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
export function buildFamilyPage(people: ThinPerson[], page: number, pageSize: number, query = '') {
  const rows = people.filter(person => person.custom_fields?.verification_fixture !== 'account-claim')
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const searchText = (person: ThinPerson) => [person.first_name, person.last_name, person.email, person.phone,
    person.account_holder_name, ...(person.account_holders || []).map(holder => holder.name)]
    .filter(Boolean).join(' ').toLowerCase()
  const groups = contactViewGroups(rows, rows, 'family')
    .map(group => ({ group, matches: terms.length === 0 || terms.every(term => [group.parent, ...group.members].some(member => member && searchText(member).includes(term))) }))
    .filter(entry => entry.matches)
    .map(({ group }) => group)
  const total = groups.length
  const start = Math.max(page - 1, 0) * pageSize
  const pageGroups: FamilyPageGroup[] = groups.slice(start, start + pageSize).map(group => {
    const memberIds = [...new Set([group.parent?.id, ...group.members.map(member => member.id)].filter((id): id is string => Boolean(id)))]
    const memberNames = Object.fromEntries([group.parent, ...group.members].filter(Boolean)
      .map(member => [member!.id, `${member!.first_name || ''} ${member!.last_name || ''}`.trim()]))
    return { id: group.id, name: group.parent ? memberNames[group.parent.id] || '' : group.holder || memberNames[memberIds[0]] || '',
      parentId: group.parent?.id ?? null, memberIds, memberNames }
  })
  return { groups: pageGroups, total, page, page_size: pageSize }
}

export { groupContactFamilies }

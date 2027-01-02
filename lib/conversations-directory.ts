import { supabaseAdmin } from '@/lib/supabase/admin'
import { crmSupabaseAdmin } from '@/lib/supabase/crm-admin'
import { normalizePhoneNumber } from '@/lib/phone'
import type { ConversationPerson } from '@/lib/conversations-live'
import { adultSmsContact, recipientAccounts, routesToAccountHolder, type RecipientAccount, type RecipientContact } from '@/lib/communication-recipients'

type DirectoryContact = RecipientContact & {
  account_holders?: { account_id: string; is_primary: boolean }[]
  students?: (NonNullable<RecipientContact['students']>[number] & {
    client_status?: string | null
    account_id?: string | null
    student_accounts?: { account_id?: string | null; communication_enabled?: boolean; accounts?: RecipientAccount | RecipientAccount[] | null }[] | null
  })[] | null
}

/** Display the routed recipient, retaining student identity only as reference. */
export function conversationContact(row: DirectoryContact): ConversationPerson {
  const studentName = `${row.first_name || ''} ${row.last_name || ''}`.trim()
  const student = row.students?.find(routesToAccountHolder)
  const accounts = recipientAccounts(row.students || [])
  const account = student ? accounts.find(account => account.phone || account.email) || accounts[0] : undefined
  const families = new Map<string, 'student' | 'holder' | 'primary'>()
  for (const entry of row.students || []) {
    if (entry.account_id) families.set(entry.account_id, 'student')
    for (const link of entry.student_accounts || []) if (link.account_id) families.set(link.account_id, 'student')
  }
  for (const holder of row.account_holders || []) families.set(holder.account_id, holder.is_primary ? 'primary' : 'holder')
  return {
    id: `person:${row.id}`, name: (account?.name?.replace(/\s*\(account\)\s*$/i, '').trim() || studentName) || row.email || row.phone || 'Contact',
    email: student ? account?.email || '' : row.email || '', phone: student ? account?.phone || '' : row.phone || '',
    // A routed student row shows the account's name, email and phone; the inbox
    // email list keeps one row per address, so it never repeats the holder's.
    accountRouted: !!student,
    student: student ? studentName : '', stage: '', profileType: 'contact', profileId: row.id, smsContactId: row.id,
    // R2: a member row shows only that person's own number. The household number
    // belongs to the family row; it is never copied onto a member.
    smsPicker: { directAdult: adultSmsContact(row), name: studentName || row.email || 'Contact', phone: row.phone || '', isStudent: !!row.students?.length,
      families: [...families].map(([id, role]) => ({ id, role })) },
  }
}

/** Complete tenant-scoped directory; never silently truncate recipient/profile resolution. */
export async function conversationDirectory(tenantId: string, includeContacts: boolean, includeLeads: boolean) {
  const people: ConversationPerson[] = []
  if (includeContacts) {
    const memberAccounts = new Set<string>()
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabaseAdmin.from('people').select('id,first_name,last_name,email,phone,account_holders(account_id,is_primary),students(client_status,account_id,is_minor,message_routing,accounts(name,email,phone),student_accounts(account_id,communication_enabled,accounts(name,email,phone)))')
        .eq('tenant_id', tenantId).order('id').range(offset, offset + 999)
      if (error) throw new Error('Contacts could not be loaded.')
      for (const row of data || []) {
        const contact = conversationContact(row)
        for (const student of row.students ?? []) {
          if (!['active', 'member'].includes((student.client_status ?? '').trim().toLowerCase())) continue
          contact.currentMember = true
          if (student.account_id) memberAccounts.add(student.account_id)
          for (const link of student.student_accounts ?? []) {
            if (link.communication_enabled !== false && link.account_id) memberAccounts.add(link.account_id)
          }
        }
        people.push(contact)
      }
      if ((data || []).length < 1000) break
    }
    // Holders can occur before their students, even on a different page.
    for (const person of people) {
      if (person.smsPicker?.families.some(family => family.role !== 'student' && memberAccounts.has(family.id))) person.currentMember = true
    }
  }
  if (includeLeads) {
    const seen = new Set<string>()
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await crmSupabaseAdmin.from('lead_intakes')
        .select('id,contact_id,intake_type,status,created_at,crm_contacts(id,full_name,email,phone)')
        .eq('tenant_id', tenantId).order('created_at', { ascending: false }).order('id').range(offset, offset + 999)
      if (error) throw new Error('Leads could not be loaded.')
      for (const row of data || []) {
        const contact = Array.isArray(row.crm_contacts) ? row.crm_contacts[0] : row.crm_contacts
        if (!contact || seen.has(contact.id)) continue
        seen.add(contact.id)
        const existing = people.find(person => person.email && contact.email && person.email.toLowerCase() === contact.email.toLowerCase()
          && normalizePhoneNumber(person.phone) && normalizePhoneNumber(person.phone) === normalizePhoneNumber(contact.phone))
        // Keep contact and lead IDs distinct unless both routing addresses agree.
        if (existing) {
          existing.aliases = [...(existing.aliases || []), `lead:${contact.id}`]
          continue
        }
        people.push({ id: `lead:${contact.id}`, name: contact.full_name || contact.email || contact.phone || 'Lead',
          email: contact.email || '', phone: contact.phone || '', student: '', stage: row.status,
          profileType: 'lead', profileId: row.id, intakeType: row.intake_type, smsContactId: contact.id })
      }
      if ((data || []).length < 1000) break
    }
  }
  return people
}
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Delete a contact only when nothing else depends on it. Deleting is refused while
 * the person holds an account, belongs to a family account, has enrollments,
 * messages, lesson records or a lead, so a stray duplicate can be removed without
 * ever taking history with it.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return Response.json({ error: 'Contact not found.' }, { status: 404, headers })
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.contactsDelete, allowDemo: false })
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status, headers })
  const tenant = access.tenantId
  const blocked = (error: string) => Response.json({ error }, { status: 409, headers })
  try {
    const person = await supabaseAdmin.from('people').select('id,phone').eq('tenant_id', tenant).eq('id', id).maybeSingle()
    if (person.error) throw person.error
    if (!person.data) return Response.json({ error: 'Contact not found.' }, { status: 404, headers })

    const holders = await supabaseAdmin.from('account_holders').select('account_id').eq('tenant_id', tenant).eq('person_id', id).limit(1)
    if (holders.error) throw holders.error
    if ((holders.data || []).length) return blocked('This contact is an account holder. Remove that role first.')

    const students = await supabaseAdmin.from('students').select('id,account_id').eq('tenant_id', tenant).eq('person_id', id)
    if (students.error) throw students.error
    const rows = (students.data || []) as Array<{ id: string; account_id?: string | null }>
    const studentIds = rows.map(row => row.id)
    if (rows.some(row => row.account_id)) return blocked('This contact belongs to a family account. Remove them from the family group first.')

    if (studentIds.length) {
      const links = await supabaseAdmin.from('student_accounts').select('student_id').eq('tenant_id', tenant).in('student_id', studentIds).limit(1)
      if (links.error) throw links.error
      if ((links.data || []).length) return blocked('This contact belongs to a family account. Remove them from the family group first.')
      const enrollments = await supabaseAdmin.from('enrollments').select('id').eq('tenant_id', tenant).in('student_id', studentIds).limit(1)
      if (enrollments.error) throw enrollments.error
      if ((enrollments.data || []).length) return blocked('This contact has enrollments. They cannot be deleted.')
    }

    const leads = await supabaseAdmin.from('lead_intakes').select('id').eq('tenant_id', tenant).eq('person_id', id).limit(1)
    if (leads.error) throw leads.error
    if ((leads.data || []).length) return blocked('This contact is attached to a lead. Close the lead first.')

    const lessonRecords = await Promise.all(['operational_lesson_attendance', 'operational_lesson_notes', 'operational_lesson_message_drafts'].map(table =>
      supabaseAdmin.from(table).select('id').eq('tenant_id', tenant).eq('student_person_id', id).limit(1)))
    for (const record of lessonRecords) {
      if (record.error) throw record.error
      if ((record.data || []).length) return blocked('This contact has lesson attendance or notes. They cannot be deleted.')
    }

    // SMS history is keyed by the stored phone value on both directions.
    const phone = typeof person.data.phone === 'string' ? person.data.phone.trim() : ''
    if (phone) {
      const messages = await Promise.all(['from_phone', 'to_phone'].map(column =>
        supabaseAdmin.from('messages').select('id').eq('tenant_id', tenant).eq(column, phone).limit(1)))
      for (const message of messages) {
        if (message.error) throw message.error
        if ((message.data || []).length) return blocked('This contact has message history. They cannot be deleted.')
      }
    }

    if (studentIds.length) {
      const removedStudent = await supabaseAdmin.from('students').delete().eq('tenant_id', tenant).in('id', studentIds)
      if (removedStudent.error) throw removedStudent.error
    }
    const removed = await supabaseAdmin.from('people').delete().eq('tenant_id', tenant).eq('id', id)
    if (removed.error) throw removed.error
    return Response.json({ success: true }, { headers })
  } catch {
    return Response.json({ error: 'Could not delete that contact. Please check before retrying.' }, { status: 503, headers })
  }
}

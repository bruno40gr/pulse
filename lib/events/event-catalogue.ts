import { eventStaffMinimum, type SetupRecord } from '@/lib/school-setup-content'
import { supabaseAdmin } from '@/lib/supabase/admin'

export async function eventCatalogue(tenant: string) {
  const { data, error } = await supabaseAdmin.from('academy_workspaces').select('state').eq('tenant_id', tenant).maybeSingle()
  if (error) throw error
  const setup = data?.state?.setup as { eventTypes?: SetupRecord[]; locations?: SetupRecord[]; teachers?: SetupRecord[]; school?: SetupRecord[] } | undefined
  return {
    event_types: (setup?.eventTypes ?? [])
      .filter(record => record.values.enabled === 'Yes' && record.values.name.trim())
      .map(record => ({ id: record.id, name: record.values.name, description: record.values.description ?? '', minimum_staff: eventStaffMinimum(record.values) })),
    locations: (setup?.locations ?? []).map(record => ({
      id: record.id, name: record.values.name,
      rooms: (record.rooms ?? []).map(room => ({ id: room.id, name: room.name, capacity: room.capacity })),
    })),
    school_name: setup?.school?.[0]?.values.name ?? '',
    staff: (setup?.teachers ?? []).map(record => ({ id: record.id, values: { name: record.values.name } })),
  }
}


import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { ownerRoomCapacities } from '@/beta-source/lib/owner-room-capacities'

export type CalendarPolicy = {
  version: 1
  capacity_unit: 'everyone'
  commitments_reviewed_from: string
  commitments_reviewed_through: string
  series: { series_id: string; service_id: string; required_people: number }[]
  blocks: { id: string; start: string; end: string; teacher_person_id: string; location_id: string; room_id: string }[]
}
export const emptyCalendarPolicy = (): CalendarPolicy => ({ version: 1, capacity_unit: 'everyone', commitments_reviewed_from: '', commitments_reviewed_through: '', series: [], blocks: [] })
export function calendarPolicy(setup: Record<string, SetupRecord[]>): CalendarPolicy {
  try { return JSON.parse(setup.calendarPolicy?.[0]?.values.policy || JSON.stringify(emptyCalendarPolicy())) } catch { return emptyCalendarPolicy() }
}
/** Empty live workspace: owner-supplied rooms only, no fictional people or hours.
 * Timezone is intentionally blank and must be explicitly selected before save.
 */
export function initialOperationalSetup(): Record<string, SetupRecord[]> {
  const names = ['Carole King', 'Control Room', 'Franz Liszt', 'Green Day', 'Kids n Keys', 'Maroon 5', 'Performance Room', 'Pink Floyd', 'Recording Studio', 'Rolling Stones', 'Stevie Wonder', 'Taylor Swift']
  return { school: [{ id: 'school', values: { name: 'Headliner Music Academy', timezone: '' } }],
    locations: [{ id: 'headliner-academy', values: { name: 'Headliner Music Academy' }, rooms: names.map(name => ({ id: `room-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, capacity: ownerRoomCapacities[name] ? String(ownerRoomCapacities[name]) : '', serviceIds: [] })) }],
    services: [], teachers: [], policies: [], plans: [], groupTypes: [],
    calendarPolicy: [{ id: 'calendar-policy', values: { policy: JSON.stringify(emptyCalendarPolicy()) } }],
  }
}
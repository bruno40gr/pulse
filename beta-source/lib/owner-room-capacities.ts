import type { SetupRecord } from '../app/content-studio-prototype/school-setup/setup-content'

/** Owner instructions, November 26, 2026; category rooms cross-referenced against
 * the private attendance review. Physical people counts, not booking readiness.
 * Minimum 3 is a lower bound, never an invented exact capacity for other rooms.
 */
export const ownerRoomCapacities: Readonly<Record<string, number>> = Object.freeze({
  'Performance Room': 30,
  'Recording Studio': 6,
  'Control Room': 4,
  'Kids n Keys': 10,
  'Tiny Keys room': 10,
  'Green Day': 6,
  'Maroon 5': 6,
  'Rolling Stones': 6,
  'Pink Floyd': 6,
})

/** One-time retrofit for the browser sample only, never live tenant provisioning.
 * Keep stable IDs, unknown rooms, service assignments and subsequent owner edits.
 */
export function upgradeSampleRoomCapacities(setup: Record<string, SetupRecord[]>, sample: boolean) {
  if (!sample || setup.ownerRoomCapacityReview?.[0]?.values.version === '2026-11-26') return setup
  return { ...setup,
    locations: (setup.locations || []).map(location => location.values.name === 'Headliner Music Academy' ? {
      ...location, rooms: location.rooms?.map(room => Object.hasOwn(ownerRoomCapacities, room.name)
        ? { ...room, capacity: String(ownerRoomCapacities[room.name]) } : room),
    } : location),
    ownerRoomCapacityReview: [{ id: 'owner-room-capacity-review', values: { version: '2026-11-26' } }],
  }
}
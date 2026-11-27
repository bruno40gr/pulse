import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'

export type NativeInstructor = { id: string; name: string }

/** Gateway identities only. Never infer a person from a display name. */
export function readNativeInstructors(value: unknown): NativeInstructor[] {
  if (!Array.isArray(value)) throw new Error('Native instructor identities are unavailable. Reload before configuring teachers.')
  const seen = new Set<string>()
  return value.map(item => {
    if (!item || typeof item.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id) || typeof item.name !== 'string' || !item.name.trim() || seen.has(item.id.toLowerCase())) throw new Error('Native instructor identities require review. No teachers were generated.')
    seen.add(item.id.toLowerCase())
    return { id: item.id.toLowerCase(), name: item.name.trim() }
  })
}

export function nativeInstructorError(id: string, instructors: NativeInstructor[], teachers: SetupRecord[], editingId?: string): string | null {
  if (!instructors.some(item => item.id === id)) return 'Choose an available native instructor from this school account.'
  if (editingId && editingId !== id) return 'An existing teacher identity cannot be reassigned. Add a separate teacher configuration instead.'
  if (teachers.some(item => item.id === id && item.id !== editingId)) return 'This native instructor already has a teacher configuration.'
  return null
}
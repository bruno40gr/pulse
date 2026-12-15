import { parseVideoSession, type VideoSession } from '@/lib/video-studio'

export type VideoProject = { id: string; updatedAt: string; session: VideoSession }
type VideoStorage = Pick<Storage, 'getItem' | 'setItem'>
const libraryKey = (tenant: string) => `pulse:video-studio:${tenant}:projects:v1`
const legacyKey = (tenant: string) => `pulse:video-studio:${tenant}:v1`

/** Browser-local projects. The original single draft remains readable and is never deleted. */
export function loadVideoProjects(storage: VideoStorage, tenant: string): VideoProject[] {
  const stored = storage.getItem(libraryKey(tenant))
  if (stored) {
    const rows: unknown = JSON.parse(stored)
    if (!Array.isArray(rows)) throw new Error('Saved videos could not be loaded in this browser.')
    const projects = rows.map((row: unknown) => {
      const item = row as Partial<VideoProject> | null
      const session = parseVideoSession(item?.session)
      if (!session || typeof item?.id !== 'string' || !item.id || typeof item.updatedAt !== 'string') {
        throw new Error('A saved video could not be opened in this browser.')
      }
      return { id: item.id, updatedAt: item.updatedAt, session }
    })
    if (new Set(projects.map(item => item.id)).size !== projects.length) throw new Error('Saved video identifiers are duplicated.')
    return projects
  }
  const legacy = storage.getItem(legacyKey(tenant))
  if (!legacy) return []
  const session = parseVideoSession(JSON.parse(legacy))
  if (!session) throw new Error('The saved video draft could not be opened.')
  return [{ id: 'legacy', updatedAt: '', session }]
}

export function saveVideoProject(storage: VideoStorage, tenant: string, project: VideoProject): VideoProject[] {
  if (!project.id || !parseVideoSession(project.session)) throw new Error('The video draft is invalid.')
  const projects = loadVideoProjects(storage, tenant)
  const next = [project, ...projects.filter(item => item.id !== project.id)]
  storage.setItem(libraryKey(tenant), JSON.stringify(next))
  return next
}

export function videoEditorHref(tenant: string, id?: string) {
  const query = new URLSearchParams({ tenant, ...(id ? { project: id } : { new: '1' }) })
  return `/dashboard/website-content/studio/video?${query}`
}
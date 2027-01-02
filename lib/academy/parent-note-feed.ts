import type { PreviewNote, PreviewStudent } from './academy-student-preview'

export type ParentNoteEntry = { student: PreviewStudent; note: PreviewNote; key: string }
export type ParentNoteThread = ParentNoteEntry & { replies: ParentNoteEntry[] }

const time = (entry: ParentNoteEntry) => Date.parse(entry.note.timestamp) || 0

/** Only shared notes from the already-authorized student projection enter the feed. */
export function parentNoteEntries(students: PreviewStudent[], notes: Record<string, PreviewNote[]>, operational: boolean): ParentNoteEntry[] {
  return students.flatMap(student => {
    const entries = operational ? student.notes : [...(notes[student.id + ':notes'] || []), ...student.notes]
    const seen = new Set<string>()
    return entries.flatMap(note => {
      if (note.audience !== 'family' || typeof note.text !== 'string') return []
      const key = JSON.stringify([student.id, note.id || note.timestamp, note.id ? '' : note.text])
      if (seen.has(key)) return []
      seen.add(key)
      return [{ student, note, key }]
    })
  })
}
export function parentNoteThreads(entries: ParentNoteEntry[]): ParentNoteThread[] {
  const roots = new Map(entries.filter(entry => !entry.note.reply_to).map(entry => [entry.key, { ...entry, replies: [] as ParentNoteEntry[] }]))
  const targets = new Map([...roots.values()].filter(entry => entry.note.id).map(entry => [JSON.stringify([entry.student.id, entry.note.id]), entry]))
  for (const entry of entries) {
    if (entry.note.reply_to) targets.get(JSON.stringify([entry.student.id, entry.note.reply_to]))?.replies.push(entry)
  }
  return [...roots.values()].sort((a, b) => time(b) - time(a)).map(root => ({ ...root, replies: root.replies.sort((a, b) => time(a) - time(b)) }))
}
export function isUnreadParentNote(entry: ParentNoteEntry, holderId: string) {
  return !!entry.note.id && entry.note.read_at === null && entry.note.actor_id !== holderId
}
export function unreadParentNoteCount(entries: ParentNoteEntry[], holderId: string) {
  return parentNoteThreads(entries).reduce((count, thread) => count + [thread, ...thread.replies].filter(entry => isUnreadParentNote(entry, holderId)).length, 0)
}

export const enrollmentListPath = '/dashboard/enrollment'

export function enrollmentEditorPath(draftId: string, single = false) {
  return `${enrollmentListPath}/${encodeURIComponent(draftId)}${single ? '?mode=single' : ''}`
}

export function isEnrollmentEditorPath(path: string) {
  return new RegExp(`^${enrollmentListPath}/[^/]+/?$`).test(path)
}

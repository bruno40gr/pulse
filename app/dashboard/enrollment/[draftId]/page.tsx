import { EnrollmentEditor } from '@/components/enrollment/EnrollmentEditor'

export default async function EnrollmentEditorPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>
  searchParams: Promise<{ mode?: string }>
}) {
  const [{ draftId }, { mode }] = await Promise.all([params, searchParams])
  return <EnrollmentEditor key={draftId} draftId={draftId} single={mode === 'single'} />
}

import { notFound } from 'next/navigation'
import { NotesReview } from './NotesReview'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Parent Portal · Notes review', robots: { index: false, follow: false } }

export default function Page() {
  // Fictional review only. Never exposed in production or connected to family APIs.
  if (process.env.VERCEL_ENV !== 'preview') notFound()
  return <NotesReview />
}

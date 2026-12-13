import { notFound } from 'next/navigation'
import VideoStudio from '@/components/content-studio/VideoStudio'

export const metadata = { title: 'Video Studio', robots: { index: false, follow: false } }

export default function VideoStudioPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <VideoStudio />
}

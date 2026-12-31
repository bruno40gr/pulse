import ImageStudioPrototype from '@/components/content-studio/ImageStudioPrototype'

export const metadata = { title: 'Creative Studio', robots: { index: false, follow: false } }

export default function ImageEditorPage() {
  return <ImageStudioPrototype connected />
}
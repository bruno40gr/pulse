import ImageStudioPrototype from '@/components/content-studio/ImageStudioPrototype'

export const metadata = { title: 'New Image Prototype', robots: { index: false, follow: false } }

export default function ImageStudioPrototypePage() {
  return <ImageStudioPrototype connected />
}

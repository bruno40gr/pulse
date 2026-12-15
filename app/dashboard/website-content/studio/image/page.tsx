import ContentStudio from '@/components/content-studio/ContentStudio'

export const metadata = { title: 'Image Editor', robots: { index: false, follow: false } }

export default function ImageEditorPage() {
  return <ContentStudio connected contentKind="design" startNewImage />
}
import ContentStudio from '@/components/content-studio/ContentStudio'

export const metadata = { title: 'Website Content', robots: { index: false, follow: false } }

export default function WebsiteContentPage() {
  return <ContentStudio connected />
}
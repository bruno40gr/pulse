import ContentStudio from '@/components/content-studio/ContentStudio'
import localFont from 'next/font/local'

const posterFont = localFont({ src: '../fonts/oswald-700.woff2', weight: '700', variable: '--font-poster' })

export const metadata = { title: 'Content Studio', robots: { index: false, follow: false } }

export default function ContentStudioPrototypePage() {
  return <div className={posterFont.variable}><ContentStudio /></div>
}
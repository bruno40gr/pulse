import { notFound, redirect } from 'next/navigation'
import SettingsClient from '../SettingsClient'

const sections = ['integrations', 'brand', 'roles', 'permissions', 'data'] as const

export default async function SettingsSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params
  const match = sections.find(item => item === section)
  if (!match) notFound()
  // Brand is no longer a settings tab. Old links keep working.
  if (match === 'brand') redirect('/dashboard/content/brand')
  return <SettingsClient key={match} section={match} />
}

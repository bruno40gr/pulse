import { parentCodesEnabled } from '@/lib/parent-session'
import { notFound } from 'next/navigation'
import { FamilySchedule } from './FamilySchedule'

export default async function ParentPortalPage({ searchParams }: { searchParams: Promise<{ tenant?: string | string[] }> }) {
  const { tenant } = await searchParams
  if (process.env.ENABLE_PARENT_PORTAL !== 'true' || typeof tenant !== 'string' ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenant)) notFound()
  const makeups = process.env.ENABLE_PRIVATE_MAKEUPS === 'true' && process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS === 'true'
  return <FamilySchedule emailCodes={parentCodesEnabled()} key={tenant} tenant={tenant} makeups={makeups} />
}

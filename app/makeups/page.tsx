import { PageHeader } from '@/components/ui/PageHeader'
import { notFound } from 'next/navigation'
import { PrivateMakeups } from '@/components/academy/PrivateMakeups'
import { spacing, typography } from '@/lib/tokens'

export default async function MakeupsPage({ searchParams }: { searchParams: Promise<{tenant?: string | string[]}> }) {
  const { tenant } = await searchParams
  if (process.env.ENABLE_PRIVATE_MAKEUPS !== 'true' || process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true'
    || typeof tenant !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenant)) notFound()
  return <main style={{ ...typography.body, maxWidth: 1120, margin: 'auto', padding: spacing.xl }}>
    <PageHeader title="Makeups" reserveBreadcrumbSpace={false} />
    <PrivateMakeups tenant={tenant} view="self" />
  </main>
}

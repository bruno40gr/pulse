import { cookies } from 'next/headers'
import DashboardLayout from '@/app/dashboard/layout'
import DemoExperiencePage from '@/components/demo/DemoExperiencePage'
import GatePage from '@/components/demo/GatePage'
import { ACCESS_COOKIE_NAME, getAccessScope, readAccessSession } from '@/lib/access'
import { demoEnvironmentActive } from '@/lib/demo-environment'

export default async function DemoPage() {
  const cookieStore = await cookies()
  const session = await readAccessSession(cookieStore.get(ACCESS_COOKIE_NAME)?.value)
  const scope = getAccessScope(session?.actor)
  // A demo visitor on the demo deployment signs in as the school's own staff, so
  // the chosen school travels on the session rather than as a demo-only scope.
  const demoTenantId = scope.kind === 'demo' ? scope.tenantId : demoEnvironmentActive() ? session?.actor.demoTenantId : undefined

  if (demoTenantId) {
    return (
      <DashboardLayout>
        <DemoExperiencePage tenantId={demoTenantId} />
      </DashboardLayout>
    )
  }

  return <GatePage />
}

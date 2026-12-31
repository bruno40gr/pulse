import { TENANT_BRAND } from '@/lib/tenant'

// Server only. Always use the authorized membership's tenant, never a request field.
export function schedulingFinancialPilot(tenantId: string) {
  return tenantId === TENANT_BRAND.headliner.id &&
    process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS === 'true' &&
    process.env.ENABLE_SCHEDULING_FINANCIAL_CONSEQUENCES === 'true'
}

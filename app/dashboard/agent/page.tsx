import { notFound } from 'next/navigation'
import { ReportingAgent } from '@/components/agent/ReportingAgent'

export default function AgentPage() {
  if (process.env.NEXT_PUBLIC_ODEON_AGENT !== '1' && process.env.NEXT_PUBLIC_ODEON_AGENT !== 'pilot') notFound()
  return <ReportingAgent />
}

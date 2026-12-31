import { notFound } from 'next/navigation'
import { Agent } from '@/components/agent/Agent'

export default function AgentPage() {
  if (process.env.NODE_ENV !== 'development' || process.env.NEXT_PUBLIC_ODEON_AGENT !== '1') notFound()
  return <Agent />
}

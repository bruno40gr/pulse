'use client'

import { Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import LoginForm, { pageStyle, cardStyle } from '@/components/account/LoginForm'

function safeNext(value: string | null) {
  return value?.startsWith('/') && !value.startsWith('//') ? value : '/dashboard'
}

function Login() {
  const router = useRouter()
  const searchParams = useSearchParams()
  return <LoginForm linkError={searchParams.get('error')} onSuccess={() => {
    const next=safeNext(searchParams.get('next'))
    // OAuth consent is a route handler, not a React page. Use a full navigation.
    if(next.startsWith('/api/mcp-oauth/authorize?')) { window.location.assign(next); return }
    router.push(next)
    router.refresh()
  }} />
}

export default function LoginPage() {
  return <Suspense fallback={<main style={pageStyle}><section style={cardStyle}>Loading…</section></main>}><Login /></Suspense>
}

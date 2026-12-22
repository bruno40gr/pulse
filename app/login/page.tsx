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
    router.push(safeNext(searchParams.get('next')))
    router.refresh()
  }} />
}

export default function LoginPage() {
  return <Suspense fallback={<main style={pageStyle}><section style={cardStyle}>Loading…</section></main>}><Login /></Suspense>
}

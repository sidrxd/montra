import { Suspense } from 'react'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthFrame } from '@/components/auth/auth-frame'
import { LoginForm } from '@/components/auth/login-form'
import { getCurrentUser } from '@/lib/auth/dal'
import { hasUsers } from '@/lib/auth/users'
import { safeNext } from '@/lib/auth/token'

export const metadata: Metadata = { title: 'Sign in' }

type Search = Promise<Record<string, string | string[] | undefined>>

export default function Page({ searchParams }: { searchParams: Search }) {
  return (
    <AuthFrame title="Sign in" foot="No account? Ask a MONTRA admin to add you under Settings.">
      <Suspense fallback={<div className="h-[212px]" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </AuthFrame>
  )
}

async function Content({ searchParams }: { searchParams: Search }) {
  // The request reads (search params, cookie) come first: they make this
  // request-time, so the account check is never answered once at build and baked in.
  const { next } = await searchParams
  if (await getCurrentUser()) redirect(safeNext(next))
  if (!hasUsers()) redirect('/setup')
  return <LoginForm next={typeof next === 'string' ? next : ''} />
}

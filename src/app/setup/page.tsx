import { Suspense } from 'react'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthFrame } from '@/components/auth/auth-frame'
import { SetupForm } from '@/components/auth/setup-form'
import { getCurrentUser } from '@/lib/auth/dal'
import { hasUsers } from '@/lib/auth/users'
import { ensureSetupCode } from '@/lib/auth/setup-code'

export const metadata: Metadata = { title: 'Set up' }

/**
 * First run. Open only while MONTRA has no accounts; after that it sends
 * everyone to sign in, so it cannot be used to make a second admin.
 */
export default function Page() {
  return (
    <AuthFrame
      title="Set up MONTRA"
      intro="Two steps. First your admin account, then the connections to Teleport, Grafana and Uptime Kuma."
      foot="Setting up MONTRA changes nothing on any server."
    >
      <Suspense fallback={<div className="h-[420px]" />}>
        <Content />
      </Suspense>
    </AuthFrame>
  )
}

async function Content() {
  if (await getCurrentUser()) redirect('/settings')
  if (hasUsers()) redirect('/login')
  // Normally created when the server started; this covers a code deleted since.
  ensureSetupCode()
  return <SetupForm />
}

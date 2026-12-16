import { Suspense } from 'react'
import type { Metadata } from 'next'
import { FleetSkeleton } from '@/components/dashboard/fleet-skeleton'
import { SettingsFrame } from '@/components/settings/settings-frame'
import { SETTINGS_ROOT } from '@/components/settings/sections'
import { PasswordForm } from '@/components/settings/accounts'
import { SignOutButton } from '@/components/auth/sign-out'
import { requireUser } from '@/lib/auth/dal'

export const metadata: Metadata = { title: 'Your account' }

export default function Page() {
  return <Suspense fallback={<FleetSkeleton title="Your account" />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  return (
    <SettingsFrame current="profile" isAdmin={me.role === 'admin'} title="Your account" crumbs={[SETTINGS_ROOT]}>
      <section aria-labelledby="who-title" className="cabinet rounded-[4px] p-[5px]">
        <div className="face flex flex-wrap items-center gap-3 rounded-[2px] px-5 py-4">
          <h2 id="who-title" className="sr-only">Signed in</h2>
          <p className="text-[14px] text-text-dim">
            Signed in as <span className="font-plate text-[17px] text-text">{me.username}</span>, {me.role === 'admin' ? 'an admin' : 'a viewer'}.
          </p>
          <SignOutButton className="switch ml-auto">Sign out</SignOutButton>
        </div>
      </section>

      <section aria-labelledby="pw-title" className="cabinet rounded-[4px] p-[5px]">
        <div className="face rounded-[2px] px-5 pb-5 pt-4">
          <h2 id="pw-title" className="font-plate text-[18px] font-semibold text-text">Change your password</h2>
          <p className="mb-4 mt-1.5 text-[14px] leading-relaxed text-text-dim">Any other device signed in as you is signed out when it changes.</p>
          <PasswordForm />
        </div>
      </section>
    </SettingsFrame>
  )
}

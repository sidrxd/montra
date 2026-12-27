import { Suspense } from 'react'
import type { Metadata } from 'next'
import { SettingsFrame, SettingsSkeleton } from '@/components/settings/settings-frame'
import { SETTINGS_ROOT } from '@/components/settings/sections'
import { PasswordForm } from '@/components/settings/accounts'
import { TwoStepForm } from '@/components/settings/two-step'
import { pendingSecret } from '@/lib/auth/two-step'
import { otpauthUri } from '@/lib/auth/totp'
import { qrPath } from '@/lib/auth/qr'
import { SignOutButton } from '@/components/auth/sign-out'
import { requireUser } from '@/lib/auth/dal'

export const metadata: Metadata = { title: 'Your account' }

export default function Page() {
  return <Suspense fallback={<SettingsSkeleton current="profile" title="Your account" crumbs={[SETTINGS_ROOT]} n={3} />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  const key = me.twoStep ? null : pendingSecret(me.username)
  const uri = key ? otpauthUri(key, me.username) : ''
  return (
    <SettingsFrame current="profile" isAdmin={me.role === 'admin'} title="Your account" crumbs={[SETTINGS_ROOT]}>
      <section aria-labelledby="who-title" className="cabinet rounded-[4px] p-[5px]">
        <div className="face flex flex-wrap items-center gap-3 rounded-[2px] px-5 py-4">
          <h2 id="who-title" className="sr-only">Signed in</h2>
          <p className="text-[14px] text-text-dim">
            Signed in as <span className="font-plate text-[17px] text-text">{me.username}</span>, {me.role === 'admin' ? 'an admin' : me.role === 'operator' ? 'an operator' : 'a viewer'}.
          </p>
          <SignOutButton className="switch ml-auto">Sign out</SignOutButton>
        </div>
      </section>

      <section aria-labelledby="ts-title" className="cabinet rounded-[4px] p-[5px]">
        <div className="face rounded-[2px] px-5 pb-5 pt-4">
          <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="led" data-on={me.twoStep ? 'live' : 'warn'} aria-hidden />
            <h2 id="ts-title" className="font-plate text-[18px] font-semibold text-text">Two-step sign-in</h2>
            <span className="tape ml-auto">{me.twoStep ? 'On' : 'Off'}</span>
          </header>
          <p className="mb-4 mt-1.5 max-w-[72ch] text-[14px] leading-relaxed text-text-dim">
            After your password, MONTRA asks for a code from your phone, so a stolen password is not enough. The Security pages open only for accounts that have it on.
          </p>
          <TwoStepForm on={me.twoStep} setup={key ? { key, uri, qr: qrPath(uri) } : null} />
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

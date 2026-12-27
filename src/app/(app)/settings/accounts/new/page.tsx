import { Suspense } from 'react'
import type { Metadata } from 'next'
import { SettingsFrame, SettingsSkeleton } from '@/components/settings/settings-frame'
import { ACCOUNTS_CRUMB, SETTINGS_ROOT } from '@/components/settings/sections'
import { AdminOnly } from '@/components/settings/account-bits'
import { AddAccountForm } from '@/components/settings/accounts'
import { requireUser } from '@/lib/auth/dal'

export const metadata: Metadata = { title: 'Add an account' }

export default function Page() {
  return <Suspense fallback={<SettingsSkeleton current="accounts" title="Add an account" crumbs={[SETTINGS_ROOT, ACCOUNTS_CRUMB]} n={1} />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  const isAdmin = me.role === 'admin'
  return (
    <SettingsFrame
      current="accounts"
      isAdmin={isAdmin}
      title="Add an account"
      crumbs={[SETTINGS_ROOT, ACCOUNTS_CRUMB]}
      sub={isAdmin ? 'Choose their username and a starting password, then give them the password in person or over a channel that does not keep history.' : undefined}
    >
      {isAdmin ? (
        <section aria-label="New account" className="cabinet rounded-[4px] p-[5px]">
          <div className="face rounded-[2px] px-5 pb-5 pt-5">
            <AddAccountForm />
          </div>
        </section>
      ) : <AdminOnly />}
    </SettingsFrame>
  )
}

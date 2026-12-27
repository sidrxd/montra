import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { SettingsFrame, SettingsSkeleton } from '@/components/settings/settings-frame'
import { ACCOUNTS_CRUMB, SETTINGS_ROOT } from '@/components/settings/sections'
import { AdminOnly, addedBy } from '@/components/settings/account-bits'
import { RemoveAccountForm } from '@/components/settings/accounts'
import { ResetTwoStepForm } from '@/components/settings/two-step'
import { requireUser } from '@/lib/auth/dal'
import { listAccounts, ROLE_WORDS } from '@/lib/auth/users'

export const metadata: Metadata = { title: 'Account' }

type Params = Promise<{ username: string }>

export default function Page({ params }: { params: Params }) {
  return <Suspense fallback={<SettingsSkeleton current="accounts" title="Account" crumbs={[SETTINGS_ROOT, ACCOUNTS_CRUMB]} n={2} />}><Content params={params} /></Suspense>
}

async function Content({ params }: { params: Params }) {
  const me = await requireUser()
  const isAdmin = me.role === 'admin'
  const crumbs = [SETTINGS_ROOT, ACCOUNTS_CRUMB]
  if (!isAdmin) return <SettingsFrame current="accounts" isAdmin={false} title="Account" crumbs={crumbs}><AdminOnly /></SettingsFrame>

  const { username } = await params
  const name = decodeURIComponent(username)
  const all = listAccounts()
  const a = all.find((x) => x.username === name)
  if (!a) notFound()
  const isMe = a.username === me.username
  const lastAdmin = a.role === 'admin' && all.filter((x) => x.role === 'admin').length === 1

  return (
    <SettingsFrame current="accounts" isAdmin title={a.username} crumbs={crumbs}>
      <section aria-labelledby="facts-title" className="cabinet rounded-[4px] p-[5px]">
        <div className="face rounded-[2px] px-5 pb-5 pt-4">
          <h2 id="facts-title" className="font-plate text-[18px] font-semibold text-text">About this account</h2>
          <dl className="mt-3 divide-y divide-line-soft rounded-[3px] bg-rail">
            <Row label="Role">{ROLE_WORDS[a.role]}</Row>
            <Row label="Added"><span className="tnum">{a.createdAt.slice(0, 10)}</span></Row>
            <Row label="Added by">{addedBy(a)}</Row>
            <Row label="Two-step sign-in">{a.twoStep ? 'On' : 'Off'}</Row>
          </dl>
        </div>
      </section>

      {a.twoStep && !isMe && (
        <section aria-labelledby="reset-title" className="cabinet rounded-[4px] p-[5px]">
          <div className="face rounded-[2px] px-5 pb-5 pt-4">
            <h2 id="reset-title" className="font-plate text-[18px] font-semibold text-text">Lost their phone?</h2>
            <p className="mb-4 mt-2 text-[14px] leading-relaxed text-text-dim">Check it is really them first, by phone or in person. They are signed out everywhere, then sign in with only their password until they set it up again.</p>
            <ResetTwoStepForm username={a.username} />
          </div>
        </section>
      )}

      <section aria-labelledby="remove-title" className="cabinet rounded-[4px] p-[5px]">
        <div className="face rounded-[2px] px-5 pb-5 pt-4">
          <h2 id="remove-title" className="font-plate text-[18px] font-semibold text-text">Remove this account</h2>
          {isMe ? (
            <p className="mt-2 text-[14px] leading-relaxed text-text-dim">
              This is the account you are signed in with, so it cannot be removed from here. To change its password, open <Link href="/settings/profile" className="text-text underline">Your account</Link>.
            </p>
          ) : lastAdmin ? (
            <p className="mt-2 text-[14px] leading-relaxed text-text-dim">This is the only admin. Make another admin first, or nobody could change connections or accounts.</p>
          ) : (
            <>
              <p className="mb-4 mt-2 text-[14px] leading-relaxed text-text-dim">They are signed out everywhere at once and can no longer sign in. To let them back, add them again.</p>
              <RemoveAccountForm username={a.username} />
            </>
          )}
        </div>
      </section>
    </SettingsFrame>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2">
      <dt className="text-[13px] text-text-dim">{label}</dt>
      <dd className="text-[14px] text-text">{children}</dd>
    </div>
  )
}

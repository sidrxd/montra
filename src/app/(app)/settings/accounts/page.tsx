import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { SettingsFrame, SettingsSkeleton } from '@/components/settings/settings-frame'
import { SETTINGS_ROOT } from '@/components/settings/sections'
import { AdminOnly, RoleCabinet, sortAccounts } from '@/components/settings/account-bits'
import { Outcome } from '@/components/auth/form-bits'
import { requireUser } from '@/lib/auth/dal'
import { listAccounts, usernameProblem } from '@/lib/auth/users'

export const metadata: Metadata = { title: 'Accounts' }

const SUB = 'Admins change alert configuration, connections and accounts, and can open the terminal, which acts on servers as their own Teleport identity. Operators can also silence and pause alerts. Viewers read the dashboards and change only their own password.'

type Search = Promise<Record<string, string | string[] | undefined>>

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<SettingsSkeleton current="accounts" title="Accounts" crumbs={[SETTINGS_ROOT]} titles={['Admins', 'Operators', 'Viewers']} sub={SUB} />}><Content searchParams={searchParams} /></Suspense>
}

async function Content({ searchParams }: { searchParams: Search }) {
  const me = await requireUser()
  const isAdmin = me.role === 'admin'
  const frame = { current: 'accounts' as const, isAdmin, title: 'Accounts', crumbs: [SETTINGS_ROOT] }
  if (!isAdmin) return <SettingsFrame {...frame}><AdminOnly /></SettingsFrame>

  const accounts = sortAccounts(listAccounts())
  const { added, removed } = await searchParams
  // Said only when it is true now, so a hand-typed ?added= cannot claim anything.
  const addedAcc = typeof added === 'string' ? accounts.find((a) => a.username === added) : undefined
  const removedOk = typeof removed === 'string' && !usernameProblem(removed) && !accounts.some((a) => a.username === removed)

  return (
    <SettingsFrame
      {...frame}
      sub={SUB}
      right={
        <Link href="/settings/accounts/new" className="switch border-cabinet-edge bg-cabinet text-text">
          <Plus className="size-4" aria-hidden /> Add an account
        </Link>
      }
    >
      {addedAcc && (
        <Outcome ok={`Account ${addedAcc.username} created as ${addedAcc.role === 'admin' ? 'an admin' : addedAcc.role === 'operator' ? 'an operator' : 'a viewer'}. Share the password with them directly, not in a chat that keeps history.`} />
      )}
      {removedOk && <Outcome ok={`Account ${removed} removed. It is signed out everywhere.`} />}
      <RoleCabinet title="Admins" accounts={accounts.filter((a) => a.role === 'admin')} me={me.username} emptyText="No admins." />
      <RoleCabinet title="Operators" accounts={accounts.filter((a) => a.role === 'operator')} me={me.username} emptyText="No operators. An operator reads everything and can silence or pause alerts, for whoever is on call." />
      <RoleCabinet title="Viewers" accounts={accounts.filter((a) => a.role === 'viewer')} me={me.username} emptyText="No viewers yet. Add one for anyone who only needs to read the dashboards." />
    </SettingsFrame>
  )
}

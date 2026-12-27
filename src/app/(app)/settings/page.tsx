import { Suspense } from 'react'
import type { Metadata } from 'next'
import { SettingsCabinet, SettingsFrame, SettingsSkeleton } from '@/components/settings/settings-frame'
import { visibleGroups } from '@/components/settings/sections'
import { requireUser } from '@/lib/auth/dal'
import { listAccounts } from '@/lib/auth/users'
import { connectionsView } from '@/lib/settings-view'

export const metadata: Metadata = { title: 'Settings' }

type Search = Promise<Record<string, string | string[] | undefined>>

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<SettingsSkeleton title="Settings" titles={['Connections', 'Access']} />}><Content searchParams={searchParams} /></Suspense>
}

/** The hub: every setting, grouped and in order, each with where it stands. */
async function Content({ searchParams }: { searchParams: Search }) {
  const me = await requireUser()
  const isAdmin = me.role === 'admin'
  const view = await connectionsView()
  const { welcome } = await searchParams
  const count = isAdmin ? listAccounts().length : 0

  return (
    <SettingsFrame
      isAdmin={isAdmin}
      title="Settings"
      sub={welcome
        ? 'Your admin account is ready. Now open each connection below and connect it. Each one is optional: MONTRA shows what it can reach and marks the rest as not connected, never as healthy.'
        : undefined}
    >
      {visibleGroups(isAdmin).map((g) => (
        <SettingsCabinet
          key={g.key}
          group={g}
          tapes={{
            teleport: view.teleport.source,
            grafana: view.grafana.source,
            'uptime-kuma': view.kuma.source,
            digitalocean: view.digitalocean.source,
            accounts: `${count} account${count === 1 ? '' : 's'}`,
            profile: `${me.username}, ${me.role}`,
          }}
        />
      ))}
    </SettingsFrame>
  )
}

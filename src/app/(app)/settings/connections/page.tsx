import { Suspense } from 'react'
import type { Metadata } from 'next'
import { SettingsCabinet, SettingsFrame, SettingsSkeleton } from '@/components/settings/settings-frame'
import { SETTINGS_GROUPS, SETTINGS_ROOT } from '@/components/settings/sections'
import { requireUser } from '@/lib/auth/dal'
import { connectionsView } from '@/lib/settings-view'

export const metadata: Metadata = { title: 'Connections' }

export default function Page() {
  return <Suspense fallback={<SettingsSkeleton title="Connections" crumbs={[SETTINGS_ROOT]} n={1} />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  const view = await connectionsView()
  const group = SETTINGS_GROUPS.find((g) => g.key === 'connections')!
  return (
    <SettingsFrame isAdmin={me.role === 'admin'} title="Connections" crumbs={[SETTINGS_ROOT]} sub={group.blurb}>
      <SettingsCabinet
        group={group}
        showTitle={false}
        tapes={{ teleport: view.teleport.source, grafana: view.grafana.source, 'uptime-kuma': view.kuma.source, digitalocean: view.digitalocean.source }}
      />
    </SettingsFrame>
  )
}

import { Suspense } from 'react'
import type { Metadata } from 'next'
import { SettingsFrame, SettingsSkeleton } from '@/components/settings/settings-frame'
import { CONNECTIONS_CRUMB, SETTINGS_ROOT } from '@/components/settings/sections'
import { KumaPanel, KumaSignInPanel } from '@/components/settings/connections'
import { Cmd, HowTo, SourceList } from '@/components/settings/connection-parts'
import { requireUser } from '@/lib/auth/dal'
import { connectionsView } from '@/lib/settings-view'

export const metadata: Metadata = { title: 'Uptime Kuma settings' }

const SUB = 'The outside watcher. Read from its own /metrics, never through Grafana, so it still answers when the monitoring pipeline is down.'

export default function Page() {
  return <Suspense fallback={<SettingsSkeleton current="uptime-kuma" title="Uptime Kuma" crumbs={[SETTINGS_ROOT, CONNECTIONS_CRUMB]} sub={SUB} />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  const { fields, session, ...v } = (await connectionsView()).kuma
  return (
    <SettingsFrame
      current="uptime-kuma"
      isAdmin={me.role === 'admin'}
      title="Uptime Kuma"
      crumbs={[SETTINGS_ROOT, CONNECTIONS_CRUMB]}
      sub={SUB}
    >
      <KumaPanel v={v} canEdit={me.role === 'admin'} />
      <KumaSignInPanel session={session} canEdit={me.role === 'admin'} />
      <HowTo
        title="Getting an API key"
        steps={[
          'Sign in to Uptime Kuma.',
          'Open Settings, then API Keys, and generate a key. It can only read /metrics.',
          'Paste it above and test.',
        ]}
        after={<>Uptime Kuma listens only on 127.0.0.1:3001 on kuma-host. From anywhere else, keep a tunnel open: <Cmd>tsh ssh -N -L 3001:127.0.0.1:3001 ops@kuma-host</Cmd></>}
      />
      <SourceList fields={fields} />
    </SettingsFrame>
  )
}

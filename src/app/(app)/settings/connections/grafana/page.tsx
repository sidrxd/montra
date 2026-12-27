import { Suspense } from 'react'
import type { Metadata } from 'next'
import { SettingsFrame, SettingsSkeleton } from '@/components/settings/settings-frame'
import { CONNECTIONS_CRUMB, SETTINGS_ROOT } from '@/components/settings/sections'
import { GrafanaPanel } from '@/components/settings/connections'
import { HowTo, SourceList } from '@/components/settings/connection-parts'
import { requireUser } from '@/lib/auth/dal'
import { connectionsView } from '@/lib/settings-view'

export const metadata: Metadata = { title: 'Grafana settings' }

const SUB = 'Alert rules, and every metric through Grafana’s datasource proxy, so MONTRA needs one credential and no network path to the metrics store.'

export default function Page() {
  return <Suspense fallback={<SettingsSkeleton current="grafana" title="Grafana" crumbs={[SETTINGS_ROOT, CONNECTIONS_CRUMB]} sub={SUB} />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  const { fields, ...v } = (await connectionsView()).grafana
  return (
    <SettingsFrame
      current="grafana"
      isAdmin={me.role === 'admin'}
      title="Grafana"
      crumbs={[SETTINGS_ROOT, CONNECTIONS_CRUMB]}
      sub={SUB}
    >
      <GrafanaPanel v={v} canEdit={me.role === 'admin'} />
      <HowTo
        title="Getting a token"
        steps={[
          'In Grafana, open Administration, then Users and access, then Service accounts.',
          'Add a service account with the Viewer role. MONTRA only reads Grafana, so it needs nothing more.',
          'Add a token to that account and paste it above. Grafana shows it once.',
          'Test. If Grafana offers more than one metrics datasource, pick one from the list the test shows.',
          'To edit alerts from MONTRA, add a second service account with the Editor role and put its token in “Alert-editing token”. Keep the first one Viewer: the test flags a token that can do more than its job.',
        ]}
      />
      <SourceList fields={fields} />
    </SettingsFrame>
  )
}

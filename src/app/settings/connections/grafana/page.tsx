import { Suspense } from 'react'
import type { Metadata } from 'next'
import { FleetSkeleton } from '@/components/dashboard/fleet-skeleton'
import { SettingsFrame } from '@/components/settings/settings-frame'
import { CONNECTIONS_CRUMB, SETTINGS_ROOT } from '@/components/settings/sections'
import { GrafanaPanel } from '@/components/settings/connections'
import { HowTo, SourceList } from '@/components/settings/connection-parts'
import { requireUser } from '@/lib/auth/dal'
import { connectionsView } from '@/lib/settings-view'

export const metadata: Metadata = { title: 'Grafana settings' }

export default function Page() {
  return <Suspense fallback={<FleetSkeleton title="Grafana" />}><Content /></Suspense>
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
      sub="Alert rules, and every metric through Grafana’s datasource proxy, so MONTRA needs one credential and no network path to the metrics store."
    >
      <GrafanaPanel v={v} canEdit={me.role === 'admin'} />
      <HowTo
        title="Getting a token"
        steps={[
          'In Grafana, open Administration, then Users and access, then Service accounts.',
          'Add a service account with the Viewer role. MONTRA only reads Grafana, so it needs nothing more.',
          'Add a token to that account and paste it above. Grafana shows it once.',
          'Test. If Grafana offers more than one metrics datasource, pick one from the list the test shows.',
        ]}
      />
      <SourceList fields={fields} />
    </SettingsFrame>
  )
}

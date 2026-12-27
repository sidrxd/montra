import { Suspense } from 'react'
import type { Metadata } from 'next'
import { SettingsFrame, SettingsSkeleton } from '@/components/settings/settings-frame'
import { CONNECTIONS_CRUMB, SETTINGS_ROOT } from '@/components/settings/sections'
import { TeleportPanel } from '@/components/settings/connections'
import { Cmd, HowTo, SourceList } from '@/components/settings/connection-parts'
import { requireUser } from '@/lib/auth/dal'
import { connectionsView } from '@/lib/settings-view'

export const metadata: Metadata = { title: 'Teleport settings' }

const SUB = 'The inventory: every server enrolled in Teleport, with its labels. A server listed here is heartbeating; whether it also ships metrics is Grafana’s question.'

export default function Page() {
  return <Suspense fallback={<SettingsSkeleton current="teleport" title="Teleport" crumbs={[SETTINGS_ROOT, CONNECTIONS_CRUMB]} sub={SUB} />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  const { fields, ...v } = (await connectionsView()).teleport
  return (
    <SettingsFrame
      current="teleport"
      isAdmin={me.role === 'admin'}
      title="Teleport"
      crumbs={[SETTINGS_ROOT, CONNECTIONS_CRUMB]}
      sub={SUB}
    >
      <TeleportPanel v={v} canEdit={me.role === 'admin'} />
      <HowTo
        title="On a laptop, and on a server"
        steps={[
          <>On a laptop, leave both fields empty and keep <Cmd>tsh login</Cmd> current. MONTRA uses that login.</>,
          <>On a server, create a Teleport Machine ID bot whose role can list nodes, for example with <Cmd>tctl bots add montra --roles=…</Cmd>.</>,
          <>Run <Cmd>tbot</Cmd> on the server with an output directory; it keeps an <Cmd>identity</Cmd> file there renewed.</>,
          <>Give that file’s full path and the proxy address above, then test.</>,
        ]}
        after="The bot’s identity expires within hours if tbot stops, and MONTRA will then say the identity has expired rather than show an empty fleet."
      />
      <SourceList fields={fields} />
    </SettingsFrame>
  )
}

import { Suspense } from 'react'
import type { Metadata } from 'next'
import { SettingsFrame, SettingsSkeleton } from '@/components/settings/settings-frame'
import { CONNECTIONS_CRUMB, SETTINGS_ROOT } from '@/components/settings/sections'
import { DigitalOceanPanel } from '@/components/settings/connections'
import { Cmd, HowTo, SourceList } from '@/components/settings/connection-parts'
import { requireUser } from '@/lib/auth/dal'
import { connectionsView } from '@/lib/settings-view'

export const metadata: Metadata = { title: 'DigitalOcean settings' }

const SUB = 'Lists droplets and what their firewalls let through. MONTRA only reads: it never changes a firewall or a droplet, and it refuses a token that can change anything.'

export default function Page() {
  return <Suspense fallback={<SettingsSkeleton current="digitalocean" title="DigitalOcean" crumbs={[SETTINGS_ROOT, CONNECTIONS_CRUMB]} sub={SUB} />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  const { fields, ...v } = (await connectionsView()).digitalocean
  return (
    <SettingsFrame
      current="digitalocean" isAdmin={me.role === 'admin'} title="DigitalOcean" crumbs={[SETTINGS_ROOT, CONNECTIONS_CRUMB]}
      sub={SUB}
    >
      <DigitalOceanPanel v={v} canEdit={me.role === 'admin'} />
      <HowTo
        title="Making the token"
        steps={[
          'In DigitalOcean, open API, then Generate New Token. Name it montra-read.',
          <>Choose Custom Scopes and tick only these five, all read: <Cmd>droplet:read</Cmd> <Cmd>firewall:read</Cmd> <Cmd>tag:read</Cmd> <Cmd>reserved_ip:read</Cmd> <Cmd>load_balancer:read</Cmd></>,
          'Set it to expire in 90 days, generate it, paste it above and press Save and test.',
        ]}
      />
      <SourceList fields={fields} />
    </SettingsFrame>
  )
}

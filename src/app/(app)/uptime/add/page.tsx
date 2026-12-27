import { Suspense, type ReactNode } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Empty } from '@/components/dashboard/empty'
import { GhostCabs, GhostRows, PageSkeleton } from '@/components/dashboard/skeleton'
import { PageShell } from '@/components/dashboard/page-shell'
import { PageFrame } from '@/components/dashboard/frame'
import { KumaSignInPanel, type KumaSession } from '@/components/settings/connections'
import { AddMonitors } from '@/components/uptime/add-monitors'
import { UptimeNav } from '@/components/uptime/nav'
import { requireUser } from '@/lib/auth/dal'
import { missingNames } from '@/lib/kuma/plan'
import { getProbes, type Probes } from '@/lib/probes'
import { connectionsView } from '@/lib/settings-view'
import type { ServiceUrl } from '@/lib/types'
import { kumaPage, type UptimeMonitor } from '@/lib/uptime-kuma'

export const metadata: Metadata = { title: 'Add monitors' }

const TITLE = 'Add monitors'
const CRUMBS = [{ href: '/uptime', label: 'Uptime' }]
const SUB = 'Uptime Kuma checks each address from its own server, and sends its own alert when one stops answering three times in a row. MONTRA only adds monitors; changing, pausing or removing one is done in Uptime Kuma.'

export default function Page() {
  return <Suspense fallback={<PageSkeleton title={TITLE} crumbs={CRUMBS} sub={SUB} what="Uptime Kuma and Grafana" filters={['Host', 'Domain']}><UptimeNav current="add" openUrl={null} /><GhostCabs n={1} /><GhostRows /></PageSkeleton>}><Content /></Suspense>
}

/** Waits for the probe read that Content started alongside the fleet read. */
async function Loaded({
  probesRead, urls, monitors, session, right, banner, nav,
}: {
  probesRead: Promise<Probes>
  /** Null when the names could not be read. */
  urls: ServiceUrl[] | null
  monitors: UptimeMonitor[]
  session: KumaSession | null
  right: ReactNode
  banner: ReactNode
  nav: ReactNode
}) {
  const probes = await probesRead
  const byName = probes.state === 'ok' ? probes.byName : null
  const { missing, leftOut } = missingNames(urls ?? [], new Set(monitors.flatMap((m) => m.hostname ?? [])))
  return (
    <AddMonitors
      missing={urls && missing.map((m) => {
        const p = byName?.[m.name]
        return { ...m, probe: p ? { ok: p.ok, status: p.status } : null }
      })}
      leftOut={leftOut}
      probed={Boolean(byName)}
      signIn={session ? null : <KumaSignInPanel session={null} canEdit />}
      title={TITLE} crumbs={CRUMBS} sub={SUB} right={right} banner={banner} nav={nav}
    />
  )
}

async function Content() {
  const me = await requireUser()
  const admin = me.role === 'admin'
  // Started before the fleet read so the two run side by side.
  const probesRead: Promise<Probes> = admin ? getProbes() : Promise.resolve({ state: 'unavailable' })
  const [openUrl, { kuma }] = await Promise.all([kumaPage(), connectionsView()])
  const nav = <UptimeNav current="add" openUrl={openUrl} />

  return (
    <PageShell>
      {({ urls, uptime }, { right, banner }) => {
        const frame = (body: ReactNode) => <PageFrame title={TITLE} crumbs={CRUMBS} right={right}>{nav}{banner}{body}</PageFrame>
        if (!admin) return frame(<Empty title="Only an admin can add monitors" body="Ask a MONTRA admin to add it, or to give you the admin role under Settings, Accounts." />)
        if (uptime.state === 'unconfigured') {
          return frame(
            <Empty
              title="Uptime Kuma is not connected"
              body="MONTRA needs its address and an API key first, to know what it already watches."
              action={<Link href="/settings/connections/uptime-kuma" className="switch mt-2 border-cabinet-edge bg-cabinet">Connect Uptime Kuma</Link>}
            />,
          )
        }
        if (uptime.state === 'error') return frame(<Empty title="Uptime Kuma could not be read" body="The reason is in the notice above. Until it answers, what is missing cannot be known and nothing can be added." />)
        return <Loaded probesRead={probesRead} urls={urls.length ? urls : null} monitors={uptime.monitors} session={kuma.session} right={right} banner={banner} nav={nav} />
      }}
    </PageShell>
  )
}

import { Suspense, type ReactNode } from 'react'
import type { Metadata } from 'next'
import { PageShell } from '@/components/dashboard/page-shell'
import { UrlList } from '@/components/dashboard/url-list'
import { GhostSub, ListSkeleton } from '@/components/dashboard/skeleton'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame } from '@/components/dashboard/frame'
import { SourceBanner } from '@/components/dashboard/source-banner'
import { requireUser } from '@/lib/auth/dal'
import { getProbes, type Probes } from '@/lib/probes'
import type { ServiceUrl } from '@/lib/types'
import type { MonitorStatus, Uptime } from '@/lib/uptime-kuma'

export const metadata: Metadata = { title: 'URLs' }

/** Hostname -> the worst status of any Uptime Kuma monitor pointed at it. */
function watchMap(uptime: Uptime): Record<string, MonitorStatus | null> | null {
  if (uptime.state !== 'ok') return null
  const order: Array<MonitorStatus | null> = ['down', 'pending', null, 'maintenance', 'up']
  const out: Record<string, MonitorStatus | null> = {}
  for (const m of uptime.monitors) {
    if (!m.hostname) continue
    const was = out[m.hostname]
    if (was === undefined || order.indexOf(m.status) < order.indexOf(was)) out[m.hostname] = m.status
  }
  return out
}

function subFor(kuma: boolean, probes: boolean) {
  const base = 'Every server name nginx answers for, grouped by the host serving it.'
  if (kuma && probes) return `${base} Two lamps per name: Uptime Kuma on the left, Grafana's probe on the right. A dark lamp means that check does not watch the name.`
  if (kuma) return `${base} A lamp marks a name Uptime Kuma watches; a dark one, a name it does not.`
  if (probes) return `${base} A lamp marks a name Grafana's probes check; a dark one, a name they do not.`
  return base
}

/** Waits for the probe read that Content started alongside the fleet read. */
async function ProbedUrls({
  probesRead, urls, uptime, canAdd, right, banner, fleetErrors,
}: {
  probesRead: Promise<Probes>
  urls: ServiceUrl[]
  uptime: Uptime
  /** An admin, who can add what is missing to Uptime Kuma. */
  canAdd: boolean
  right: ReactNode
  banner: ReactNode
  fleetErrors: number
}) {
  const probes = await probesRead
  const watch = watchMap(uptime)
  const probe = probes.state === 'ok' ? probes.byName : null
  // A Grafana outage is already named in the fleet banner; say it once.
  const probeError = probes.state === 'error' && fleetErrors === 0
    ? <SourceBanner errors={[`grafana probes: ${probes.message}`]} />
    : null
  return (
    <UrlList
      urls={urls}
      watch={watch}
      probe={probe}
      canAdd={canAdd}
      title="URLs"
      sub={subFor(Boolean(watch), Boolean(probe))}
      right={right}
      banner={<>{banner}{probeError}</>}
    />
  )
}

async function Content() {
  const me = await requireUser()
  // Started before the fleet read so the two run side by side.
  const probesRead = getProbes()
  return (
    <PageShell>
      {({ urls, uptime, errors }, { right, banner }) =>
        urls.length === 0 ? (
          <PageFrame title="URLs" right={right}>
            {banner}
            <Empty
              title="No URLs collected"
              body="nginx_vhost is not arriving. The collector reads nginx -T every ten minutes on each web host; without a Grafana token this page cannot see it either."
            />
          </PageFrame>
        ) : (
          <ProbedUrls probesRead={probesRead} urls={urls} uptime={uptime} canAdd={me.role === 'admin'} right={right} banner={banner} fleetErrors={errors.length} />
        )
      }
    </PageShell>
  )
}

export default function Page() {
  return <Suspense fallback={<ListSkeleton title="URLs" filters={['Host', 'Domain', 'Coverage']} sub={<GhostSub />} />}><Content /></Suspense>
}

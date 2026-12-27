import { Suspense } from 'react'
import type { Metadata } from 'next'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT } from '@/components/alerting/frame'
import { RoutingEditor } from '@/components/alerting/routing-editor'
import { requireUser } from '@/lib/auth/dal'
import { stable } from '@/lib/alerting/http'
import { getRoutes, listContactPoints, listMuteTimings } from '@/lib/alerting/notify'
import { listInstances } from '@/lib/alerting/am'
import { TRIAL_RECEIVER } from '@/lib/alerting/trial'

export const metadata: Metadata = { title: 'Routing' }

const SUB = 'Rules that do not name a contact point are routed here, by their labels.'

export default function Page() {
  return <Suspense fallback={<AlertingSkeleton current="routing" title="Routing" crumbs={[ALERTS_ROOT]} wide n={3} sub={SUB} />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  const frame = { current: 'routing' as const, title: 'Routing', crumbs: [ALERTS_ROOT], wide: true }
  let data
  try {
    const [tree, cps, timings, instances] = await Promise.all([getRoutes(), listContactPoints(), listMuteTimings(), listInstances()])
    data = { tree, cps, timings, instances }
  } catch (e) {
    return <AlertingFrame {...frame}><Empty title="Grafana could not be read" body={e instanceof Error ? e.message : String(e)} /></AlertingFrame>
  }
  const seen = new Set<string>()
  const samples = data.instances.filter((a) => { const k = `${a.labels.alertname}|${a.labels.instance}`; if (seen.has(k)) return false; seen.add(k); return true })
    .slice(0, 40)
    .map((a) => ({ title: `${a.labels.alertname} on ${a.labels.instance ?? '?'}`, labels: Object.fromEntries(Object.entries(a.labels).filter(([k]) => !k.startsWith('__'))) }))
  return (
    <AlertingFrame {...frame} sub={SUB}>
      <RoutingEditor tree={data.tree} baseHash={stable(data.tree)} receivers={data.cps.map((c) => c.name).filter((n) => n !== TRIAL_RECEIVER)}
        timings={data.timings.map((t) => t.name)} samples={samples} canEdit={me.role === 'admin'} />
    </AlertingFrame>
  )
}

import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT } from '@/components/alerting/frame'
import { Cab } from '@/components/alerting/bits'
import { DeleteMute } from '@/components/alerting/act-forms'
import { Outcome } from '@/components/auth/form-bits'
import { requireUser } from '@/lib/auth/dal'
import { getRoutes, listMuteTimings } from '@/lib/alerting/notify'
import { describeWindow, type MuteTiming, type Route } from '@/lib/alerting/model'

export const metadata: Metadata = { title: 'Mute timings' }

const SUB = 'Recurring or planned quiet: maintenance windows, nights for non-urgent routes. Unlike a silence, a mute timing repeats and is attached to routes.'
type Search = Promise<Record<string, string | string[] | undefined>>

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<AlertingSkeleton current="mute" title="Mute timings" crumbs={[ALERTS_ROOT]} n={2} sub={SUB} />}><Content searchParams={searchParams} /></Suspense>
}

async function Content({ searchParams }: { searchParams: Search }) {
  const me = await requireUser()
  const q = await searchParams
  const frame = { current: 'mute' as const, title: 'Mute timings', crumbs: [ALERTS_ROOT] }
  let timings: MuteTiming[], tree: Route
  try { [timings, tree] = await Promise.all([listMuteTimings(), getRoutes()]) } catch (e) {
    return <AlertingFrame {...frame}><Empty title="Grafana could not be read" body={e instanceof Error ? e.message : String(e)} /></AlertingFrame>
  }
  const used = new Map<string, number>()
  const walk = (r: Route) => { for (const t of r.mute_time_intervals ?? []) used.set(t, (used.get(t) ?? 0) + 1); r.routes?.forEach(walk) }
  walk(tree)
  const isAdmin = me.role === 'admin'
  return (
    <AlertingFrame {...frame} sub={SUB}
      right={isAdmin ? <Link href="/alerts/mute-timings/new" className="switch border-cabinet-edge bg-cabinet text-text"><Plus className="size-4" aria-hidden /> New mute timing</Link> : undefined}>
      {typeof q.saved === 'string' && <Outcome ok={`Mute timing “${q.saved}” saved. Attach it to a route on the Routing page for it to take effect.`} />}
      {timings.length === 0 ? <Empty title="No mute timings" body="Nothing is ever muted on a schedule. Before planned work, create one with an end, and attach it to the routes concerned." /> : timings.map((t) => (
        <Cab key={t.name} title={t.name} id={`mt-${t.name}`} right={<span className="tape">{used.get(t.name) ? `${used.get(t.name)} route(s)` : 'unused'}</span>}>
          <ul className="mb-3 space-y-1 text-[14px] text-text-dim">{t.time_intervals.map((w, i) => <li key={i}>{describeWindow(w)}</li>)}</ul>
          {isAdmin && <div className="flex flex-wrap gap-2"><Link className="switch" href={`/alerts/mute-timings/${encodeURIComponent(t.name)}`}>Edit</Link>{!used.get(t.name) && <DeleteMute name={t.name} />}</div>}
        </Cab>
      ))}
    </AlertingFrame>
  )
}

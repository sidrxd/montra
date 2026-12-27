import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Plus, ChevronRight } from 'lucide-react'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT } from '@/components/alerting/frame'
import { Outcome } from '@/components/auth/form-bits'
import { requireUser } from '@/lib/auth/dal'
import { rulesByReceiver } from '@/lib/alerting/rules'
import { listContactPoints } from '@/lib/alerting/notify'

export const metadata: Metadata = { title: 'Contact points' }

const SUB = 'Where notifications go: a Telegram group, an email address, a Slack channel or a webhook. Rules send to one directly, or the routing tree picks one.'
type Search = Promise<Record<string, string | string[] | undefined>>

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<AlertingSkeleton current="contacts" title="Contact points" crumbs={[ALERTS_ROOT]} rows={8} sub={SUB} />}><Content searchParams={searchParams} /></Suspense>
}

async function Content({ searchParams }: { searchParams: Search }) {
  const me = await requireUser()
  const q = await searchParams
  const frame = { current: 'contacts' as const, title: 'Contact points', crumbs: [ALERTS_ROOT] }
  let cps
  try { cps = await listContactPoints(await rulesByReceiver()) } catch (e) {
    return <AlertingFrame {...frame}><Empty title="Grafana could not be read" body={e instanceof Error ? e.message : String(e)} /></AlertingFrame>
  }
  return (
    <AlertingFrame {...frame} sub={SUB}
      right={me.role === 'admin' ? <Link href="/alerts/contact-points/new" className="switch border-cabinet-edge bg-cabinet text-text"><Plus className="size-4" aria-hidden /> New contact point</Link> : undefined}>
      {typeof q.saved === 'string' && <Outcome ok={`Contact point “${q.saved}” saved and checked. Send a test message to be sure it arrives.`} />}
      {typeof q.deleted === 'string' && <Outcome ok={`Contact point “${q.deleted}” deleted.`} />}
      <section className="cabinet rounded-[4px] p-[5px]">
        <ul className="flex flex-col gap-px overflow-hidden rounded-[2px] bg-rail">
          {cps.map((c) => (
            <li key={c.uid}>
              <Link href={`/alerts/contact-points/${encodeURIComponent(c.uid)}`} className="row-hover face flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-face-hi">
                <span className="led" data-on={c.usedByRules.length || c.usedByRoutes ? 'live' : undefined} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="font-plate block text-[16px] text-text">{c.name}</span>
                  <span className="block text-[13px] text-text-dim">{c.usedByRules.length} rule(s) send here directly · {c.usedByRoutes} route(s){!c.usedByRules.length && !c.usedByRoutes ? ' · unused' : ''}</span>
                </span>
                <span className="tape">{c.type}</span>
                {c.provenance && <span className="tape">locked</span>}
                <ChevronRight className="size-4 text-text-faint" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </AlertingFrame>
  )
}

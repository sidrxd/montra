import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT } from '@/components/alerting/frame'
import { Cab } from '@/components/alerting/bits'
import { Outcome } from '@/components/auth/form-bits'
import { requireUser } from '@/lib/auth/dal'
import { listTemplates } from '@/lib/alerting/notify'

export const metadata: Metadata = { title: 'Message templates' }

const SUB = 'Templates shape the text contact points send. A contact point refers to a template by the name defined inside it.'
type Search = Promise<Record<string, string | string[] | undefined>>

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<AlertingSkeleton current="templates" title="Message templates" crumbs={[ALERTS_ROOT]} n={2} sub={SUB} />}><Content searchParams={searchParams} /></Suspense>
}

async function Content({ searchParams }: { searchParams: Search }) {
  const me = await requireUser()
  const q = await searchParams
  const frame = { current: 'templates' as const, title: 'Message templates', crumbs: [ALERTS_ROOT] }
  let list
  try { list = await listTemplates() } catch (e) {
    return <AlertingFrame {...frame}><Empty title="Grafana could not be read" body={e instanceof Error ? e.message : String(e)} /></AlertingFrame>
  }
  return (
    <AlertingFrame {...frame} sub={SUB}
      right={me.role === 'admin' ? <Link href="/alerts/templates/new" className="switch border-cabinet-edge bg-cabinet text-text"><Plus className="size-4" aria-hidden /> New template</Link> : undefined}>
      {typeof q.saved === 'string' && <Outcome ok={`Template “${q.saved}” saved and checked.`} />}
      {list.length === 0 ? <Empty title="No templates" body="Contact points use Grafana’s default message." /> : list.map((t) => {
        const defines = [...t.template.matchAll(/define\s+"([^"]+)"/g)].map((m) => m[1])
        return (
          <Cab key={t.name} title={t.name} id={`tp-${t.name}`} right={me.role === 'admin' ? <Link className="switch" href={`/alerts/templates/${encodeURIComponent(t.name)}`}>Edit</Link> : undefined}>
            <p className="text-[14px] text-text-dim">Defines {defines.map((d) => <code key={d} className="mx-0.5 rounded-[2px] bg-rail px-1.5 py-0.5 text-[12.5px] text-text">{d}</code>)} · {t.template.length.toLocaleString()} characters{t.provenance ? ' · locked' : ''}</p>
          </Cab>
        )
      })}
    </AlertingFrame>
  )
}

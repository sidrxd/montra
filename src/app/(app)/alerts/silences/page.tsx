import { Suspense } from 'react'
import type { Metadata } from 'next'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT } from '@/components/alerting/frame'
import { Cab, ago, when } from '@/components/alerting/bits'
import { ExpireSilence, SilenceForm } from '@/components/alerting/act-forms'
import { requireUser } from '@/lib/auth/dal'
import { listInstances, listSilences } from '@/lib/alerting/am'
import type { Silence } from '@/lib/alerting/model'

export const metadata: Metadata = { title: 'Silences' }

const SUB = 'A silence stops notifications for matching alerts for a while. It does not stop evaluation, and it always ends. For planned, recurring quiet use a mute timing.'
type Search = Promise<Record<string, string | string[] | undefined>>

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<AlertingSkeleton current="silences" title="Silences" crumbs={[ALERTS_ROOT]} titles={['New silence', 'Active and pending']} sub={SUB} />}><Content searchParams={searchParams} /></Suspense>
}

/** "?m=instance=web-1&m=alertname=Disk" prefills the form, from a host, a rule or a firing alert. */
function prefill(m: string | string[] | undefined) {
  return (Array.isArray(m) ? m : m ? [m] : []).map((x) => {
    const r = /^([a-zA-Z_][a-zA-Z0-9_]*)(=~|!~|!=|=)(.*)$/.exec(x)
    return r ? { name: r[1], op: r[2], value: r[3] } : null
  }).filter(Boolean) as Array<{ name: string; op: string; value: string }>
}

async function Content({ searchParams }: { searchParams: Search }) {
  const me = await requireUser()
  const q = await searchParams
  const frame = { current: 'silences' as const, title: 'Silences', crumbs: [ALERTS_ROOT] }
  let silences: Silence[], instances: Awaited<ReturnType<typeof listInstances>>
  try { [silences, instances] = await Promise.all([listSilences(), listInstances()]) } catch (e) {
    return <AlertingFrame {...frame}><Empty title="Grafana could not be read" body={e instanceof Error ? e.message : String(e)} /></AlertingFrame>
  }
  const canOperate = me.role !== 'viewer'
  const live = silences.filter((s) => s.status.state !== 'expired')
  const past = silences.filter((s) => s.status.state === 'expired').slice(0, 20)
  const covered = (s: Silence) => instances.filter((a) => a.status.silencedBy?.includes(s.id)).length
  const row = (s: Silence) => (
    <li key={s.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2.5">
      <span className="led mt-[6px]" data-on={s.status.state === 'active' ? 'locate' : undefined} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block break-all font-mono text-[12.5px] text-text">{s.matchers.map((m) => `${m.name}${m.isEqual === false ? '!' : ''}${m.isRegex ? '=~' : '='}${m.value}`).join(', ')}</span>
        <span className="block text-[13px] text-text-dim">{s.comment} <span className="text-text-faint">by {s.createdBy}</span></span>
      </span>
      <span className="text-[12.5px] text-text-faint">{s.status.state === 'expired' ? `ended ${ago(s.endsAt)}` : s.status.state === 'pending' ? `starts ${when(s.startsAt)}` : `ends ${ago(s.endsAt)} (${when(s.endsAt)})`}</span>
      {s.status.state === 'active' && <span className="tape">{covered(s)} alert(s) held</span>}
      {canOperate && s.status.state !== 'expired' && <ExpireSilence id={s.id} />}
    </li>
  )
  return (
    <AlertingFrame {...frame} sub={SUB}>
      {canOperate ? (
        <Cab title="New silence" id="new"><SilenceForm initial={prefill(q.m)} /></Cab>
      ) : <Empty title="Only an operator or admin can silence alerts" body="Ask whoever is on call." />}
      <Cab title={`Active and pending (${live.length})`} id="live">
        {live.length ? <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">{live.map(row)}</ul> : <p className="text-[14px] text-text-faint">No silences. Every matching alert notifies.</p>}
      </Cab>
      {past.length > 0 && <Cab title="Recently ended" id="past"><ul className="divide-y divide-line-soft rounded-[3px] bg-rail">{past.map(row)}</ul></Cab>}
    </AlertingFrame>
  )
}

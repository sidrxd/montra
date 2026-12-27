import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChecksFrame, ChecksSkeleton, CHECKS_ROOT } from '@/components/checks/frame'
import { CheckLamp, HistoryStrip, LatencyLine, STATUS_WORD } from '@/components/checks/bits'
import { DeleteCheck, OutcomeView, PauseResume, RunNow } from '@/components/checks/act'
import { Cab, KV, when } from '@/components/alerting/bits'
import { requireUser } from '@/lib/auth/dal'
import { templateFor } from '@/lib/checks/catalog'
import { describeSchedule } from '@/lib/checks/schedule'
import { getCheck, readResults, readState } from '@/lib/checks/store'
import { CATEGORY_WORDS } from '@/lib/checks/types'

export const metadata: Metadata = { title: 'Third-party check' }
type Params = Promise<{ id: string }>
type Search = Promise<{ saved?: string }>

export default function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  return <Suspense fallback={<ChecksSkeleton current={null} title="Check" crumbs={[CHECKS_ROOT]} n={3} />}><Content params={params} searchParams={searchParams} /></Suspense>
}

const HOW = { schedule: 'scheduled', now: 'run now', confirm: 'confirming retry' } as const

async function Content({ params, searchParams }: { params: Params; searchParams: Search }) {
  const me = await requireUser()
  const { id } = await params
  const { saved } = await searchParams
  const d = getCheck(id)
  if (!d) notFound()
  const t = templateFor(d.template)
  const s = readState().checks[d.id]
  const runs = readResults(d.id)
  const status = !d.enabled ? 'paused' : s?.confirmed ?? (s?.last ? s.last.status : 'never')
  const isAdmin = me.role === 'admin'
  const canOperate = me.role !== 'viewer'
  const fails30 = runs.filter((r) => r.status === 'fail').length
  return (
    <ChecksFrame current={null} title={d.name} crumbs={[CHECKS_ROOT]}
      sub={<span className="flex flex-wrap items-center gap-2">{t?.provider ?? d.template}{d.products.map((p) => <span key={p} className="tape">{p}</span>)}</span>}
      right={isAdmin ? <Link href={`/third-parties/${d.id}/edit`} className="switch">Edit</Link> : undefined}>
      {saved && <p role="status" className="text-[14px] text-text"><span className="led mr-2 align-middle" data-on="live" aria-hidden />{saved === 'add' ? 'Saved. Its first run has started; reload in a few seconds for the result.' : 'Saved. Its next run uses the new settings.'}</p>}

      <Cab title={<span className="flex items-center gap-2"><CheckLamp status={status} />{STATUS_WORD[status]}</span>} tone={status === 'fail' ? 'alarm' : status === 'warn' ? 'warn' : undefined}>
        <div className="space-y-4">
          {s?.last ? <OutcomeView o={s.last} /> : <p className="text-[14px] text-text-dim">It has not run yet.</p>}
          <KV rows={[
            ['Last run', s?.lastRunAt ? `${when(s.lastRunAt)} (${s.last ? HOW[s.last.how] : ''})${s.last?.flaky ? ', passed on retry' : ''}` : 'never'],
            ['State since', s?.confirmedSince ? when(s.confirmedSince) : '—'],
            ['Next run', d.enabled ? (s?.nextRunAt ? when(s.nextRunAt) : 'within a minute') : 'paused'],
            ['Schedule', describeSchedule(d.schedule)],
            ['Messages', d.notify ? (s?.told ? `on; last told "${STATUS_WORD[s.told]}" ${s.toldAt ? when(s.toldAt) : ''}` : 'on') : 'off: recorded only'],
          ]} />
          {canOperate && (
            <div className="flex flex-wrap items-start gap-4">
              <RunNow id={d.id} />
              <PauseResume id={d.id} enabled={d.enabled} />
            </div>
          )}
        </div>
      </Cab>

      <Cab title="Last 30 days">
        <div className="space-y-3">
          <p className="text-[14px] text-text-dim">{runs.length} run{runs.length === 1 ? '' : 's'}, {fails30} failed{runs.some((r) => r.flaky) ? `, ${runs.filter((r) => r.flaky).length} passed only on retry` : ''}.</p>
          <HistoryStrip runs={runs} />
          <LatencyLine runs={runs} />
          {runs.length > 0 && (
            <ul className="divide-y divide-line-soft rounded-[3px] bg-rail text-[13.5px]">
              {runs.slice(-12).reverse().map((r) => (
                <li key={r.at} className="flex items-start gap-2.5 px-3 py-2">
                  <span className="mt-[6px]"><CheckLamp status={r.status} /></span>
                  <span className="min-w-0 flex-1 text-text-dim">{r.reason}</span>
                  <span className="shrink-0 text-right text-[12.5px] text-text-faint">{when(r.at)}<br />{r.ms} ms · {HOW[r.how]}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Cab>

      <Cab title="What it checks">
        <KV rows={[
          ['Kind', t ? `${t.name} (${CATEGORY_WORDS[t.category]})` : `${d.template}: no longer in the catalog`],
          ['Calls', t?.what ?? '—'],
          ['Cost', t ? (t.tier === 'free' ? 'free, read-only' : t.unitCost ?? t.tier) : '—'],
          ['Provider docs', t ? <a key="d" className="underline" href={t.docs} target="_blank" rel="noreferrer">{t.docs.replace(/^https:\/\//, '').slice(0, 60)}</a> : '—'],
          ['Settings', Object.keys(d.values).length ? Object.entries(d.values).map(([k, v]) => `${k}: ${v}`).join(' · ') : 'none'],
          ['Secrets', Object.keys(d.secrets).length ? `${Object.keys(d.secrets).join(', ')} (set, never shown)` : 'none'],
          ['Added', `${when(d.createdAt)} by ${d.createdBy}; last changed ${when(d.updatedAt)} by ${d.updatedBy}`],
        ]} />
      </Cab>

      {isAdmin && <Cab title="Delete this check"><DeleteCheck id={d.id} name={d.name} /></Cab>}
    </ChecksFrame>
  )
}

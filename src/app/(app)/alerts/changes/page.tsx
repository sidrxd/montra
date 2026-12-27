import { Suspense } from 'react'
import type { Metadata } from 'next'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT } from '@/components/alerting/frame'
import { Cab, Diff, when } from '@/components/alerting/bits'
import { AdoptBaseline, ExportNow, UndoChange } from '@/components/alerting/act-forms'
import { requireUser } from '@/lib/auth/dal'
import { listChanges } from '@/lib/alerting/changes'
import { drift, listExports } from '@/lib/alerting/inventory'

export const metadata: Metadata = { title: 'Alerting changes' }

const SUB = 'Every alerting change made through MONTRA, with what it was before. And anything changed in Grafana without MONTRA.'

export default function Page() {
  return <Suspense fallback={<AlertingSkeleton current="changes" title="Changes" crumbs={[ALERTS_ROOT]} titles={['Changed outside MONTRA', 'History', 'Exports']} sub={SUB} />}><Content /></Suspense>
}

const OUTCOME: Record<string, { lamp?: string; word: string }> = {
  applied: { lamp: 'live', word: 'applied' },
  restored: { lamp: 'warn', word: 'did not match, so put back' },
  failed: { lamp: 'alarm', word: 'failed' },
  pending: { lamp: 'warn', word: 'started, no outcome recorded' },
}

async function Content() {
  const me = await requireUser()
  const frame = { current: 'changes' as const, title: 'Changes', crumbs: [ALERTS_ROOT] }
  const changes = listChanges(200)
  let d: Awaited<ReturnType<typeof drift>> | null = null
  let driftError = ''
  try { d = await drift() } catch (e) { driftError = e instanceof Error ? e.message : String(e) }
  const isAdmin = me.role === 'admin'
  const exports = listExports()
  return (
    <AlertingFrame {...frame} sub={SUB}>
      <Cab title="Changed outside MONTRA" id="drift" tone={d && d.drift.length ? 'warn' : undefined}>
        {driftError ? <p className="text-[14px] text-alarm">{driftError}</p> : !d?.baseline ? (
          <div className="space-y-3">
            <p className="text-[14px] text-text-dim">MONTRA has no record of the current state yet, so it cannot tell what changes elsewhere. Record it once; from then on, changes made in Grafana directly show here.</p>
            {isAdmin && <AdoptBaseline />}
          </div>
        ) : d.drift.length === 0 ? <p className="text-[14px] text-text-dim">Nothing. All {d.total} alerting resources are as MONTRA last saw them.</p> : (
          <div className="space-y-3">
            <p className="text-[14px] text-text-dim">{d.drift.length} of {d.total} differ from what MONTRA last recorded. Review them; then adopt the current state, or put things back from the history below.</p>
            {d.drift.map((x) => (
              <details key={x.key} className="rounded-[3px] bg-rail px-3 py-2">
                <summary className="cursor-pointer text-[14px] text-text"><span className="tape mr-2">{x.kind}</span>{x.key}</summary>
                <div className="mt-2"><Diff before={x.known} after={x.current} /></div>
              </details>
            ))}
            {isAdmin && <AdoptBaseline />}
          </div>
        )}
      </Cab>

      <Cab title={`History (${changes.length})`} id="history">
        {changes.length === 0 ? <Empty title="No changes made through MONTRA yet" body="Every create, edit, pause, silence and delete will be listed here, with the previous version." /> : (
          <ul className="space-y-2">
            {changes.map((c) => (
              <li key={c.id} id={c.id} className="scroll-mt-24 rounded-[3px] bg-rail px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px]">
                  <span className="led" data-on={OUTCOME[c.outcome]?.lamp} aria-hidden />
                  <span className="font-plate text-text">{c.title}</span>
                  <span className="tape">{c.action}</span>
                  <span className="text-text-faint">{when(c.at)} by {c.by}</span>
                  <span className="text-[13px] text-text-dim">{OUTCOME[c.outcome]?.word ?? c.outcome}</span>
                  {isAdmin && c.outcome === 'applied' && ['rule', 'routes', 'mute', 'template'].includes(c.kind) && <span className="ml-auto"><UndoChange id={c.id} /></span>}
                </div>
                <p className="mt-1 text-[13.5px] text-text-dim">{c.summary}</p>
                {c.error && <p className="mt-1 text-[13.5px] text-alarm">{c.error}</p>}
                {(c.before != null || c.after != null) && <details className="mt-1"><summary className="cursor-pointer text-[13px] text-text-faint">Before and after</summary><Diff before={c.before} after={c.after} /></details>}
              </li>
            ))}
          </ul>
        )}
      </Cab>

      <Cab title="Exports" id="exports">
        <p className="mb-3 text-[14px] text-text-dim">Once a day MONTRA saves every rule, contact point (secrets redacted), the routing tree, mute timings and templates as one JSON file in its data folder, keeping 30 days. It can be re-imported through Grafana’s provisioning API.</p>
        {exports.length ? <ul className="mb-3 space-y-1 text-[14px]">{exports.slice(0, 10).map((f) => <li key={f}><a className="text-text underline" href={`/api/alerting/export?file=${encodeURIComponent(f)}`}>{f}</a></li>)}</ul> : <p className="mb-3 text-[14px] text-text-faint">None yet.</p>}
        {isAdmin && <ExportNow />}
      </Cab>
    </AlertingFrame>
  )
}

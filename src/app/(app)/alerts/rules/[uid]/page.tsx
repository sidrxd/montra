import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT, crumb } from '@/components/alerting/frame'
import { Empty } from '@/components/dashboard/empty'
import { Cab, Code, Diff, KV, STATE_WORD, StateLamp, Tapes, ago, when } from '@/components/alerting/bits'
import { DeleteRule, GroupInterval, PauseButton, RestoreVersion, TrialForm } from '@/components/alerting/act-forms'
import { Outcome } from '@/components/auth/form-bits'
import { requireUser } from '@/lib/auth/dal'
import { listRules, projection, ruleHash, ruleHistory, ruleVersions } from '@/lib/alerting/rules'
import { getRoutes } from '@/lib/alerting/notify'
import { deliveriesFor } from '@/lib/alerting/route-sim'
import { trialDeliveries, trialOf } from '@/lib/alerting/trial'
import { describeRule, toForm, fitsBuilder } from '@/lib/alerting/model'

export const metadata: Metadata = { title: 'Alert rule' }
type Params = Promise<{ uid: string }>
type Search = Promise<Record<string, string | string[] | undefined>>

export default function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  return <Suspense fallback={<AlertingSkeleton current="rules" title="Rule" crumbs={[ALERTS_ROOT, crumb('rules')]} titles={['Now', 'Definition', 'Who hears about it', 'State changes, last 7 days', 'Versions']} />}><Content params={params} searchParams={searchParams} /></Suspense>
}

async function Content({ params, searchParams }: { params: Params; searchParams: Search }) {
  const me = await requireUser()
  const { uid: raw } = await params
  const { saved } = await searchParams
  const uid = decodeURIComponent(raw)
  let loaded
  try {
    loaded = await Promise.all([listRules(), getRoutes().catch(() => null)])
  } catch {
    return <AlertingFrame current="rules" title="Rule" crumbs={[ALERTS_ROOT, crumb('rules')]}><Empty title="Grafana could not be read" body="Grafana did not answer, so this page has nothing to show. Nothing was changed. Reload in a moment; if it keeps failing, check Settings › Connections › Grafana." /></AlertingFrame>
  }
  const [{ rules }, tree] = loaded
  const v = rules.find((r) => r.rule.uid === uid)
  if (!v) notFound()
  const [versions, history] = await Promise.all([ruleVersions(uid).catch(() => []), ruleHistory(uid).catch(() => [])])
  const r = v.rule
  const form = fitsBuilder(r) ? toForm(r) : null
  const trial = trialOf(r)
  const isAdmin = me.role === 'admin'
  const canOperate = me.role === 'admin' || me.role === 'operator'
  const receiver = r.notification_settings?.receiver
  const firing = v.state.instances.filter((i) => /alerting|firing/i.test(i.state))
  const sample = { ...(r.labels ?? {}), alertname: r.title, grafana_folder: v.folderTitle, ...(firing[0]?.labels ?? {}) }
  const routes = deliveriesFor(tree, sample, receiver)
  const deliveries = trial ? trialDeliveries(uid, 50) : []

  return (
    <AlertingFrame
      current="rules"
      title={r.title}
      crumbs={[ALERTS_ROOT, crumb('rules')]}
      sub={form ? describeRule(form) : 'This rule is not query → reduce → threshold, so it is shown here but edited as JSON.'}
      right={isAdmin ? <Link href={`/alerts/rules/${encodeURIComponent(uid)}/edit`} className="switch border-cabinet-edge bg-cabinet text-text">Edit</Link> : undefined}
    >
      {typeof saved === 'string' && <Outcome ok={`Saved and checked against what Grafana stored. Change ${saved} is recorded under Changes.`} />}

      <Cab title="Now" id="now" tone={v.state.state === 'firing' ? 'alarm' : v.state.state === 'pending' ? 'warn' : undefined}>
        <div className="mb-3 flex flex-wrap items-center gap-3 text-[14px]">
          <StateLamp state={v.state.state} />
          <span className="font-plate text-[16px] text-text">{STATE_WORD[v.state.state] ?? v.state.state}</span>
          <span className="text-text-dim">{firing.length ? `${firing.length} firing instance(s)` : 'nothing firing'}</span>
          {v.state.lastEvaluation
            ? <span className="text-text-faint">evaluated {ago(v.state.lastEvaluation)}</span>
            : v.state.state !== 'paused' && <span className="text-text-faint">not evaluated yet</span>}
          {canOperate && <span className="ml-auto flex flex-wrap gap-2">
            <PauseButton uid={uid} paused={Boolean(r.isPaused)} />
            <Link className="switch" href={`/alerts/silences?m=${encodeURIComponent(`alertname=${r.title}`)}`}>Silence this rule</Link>
          </span>}
        </div>
        {v.state.error && <p className="mb-3 text-[14px] text-alarm">Error: {v.state.error}</p>}
        {v.state.instances.length > 0 && (
          <ul className="max-h-[300px] divide-y divide-line-soft overflow-auto rounded-[3px] bg-rail">
            {v.state.instances.slice(0, 100).map((i, k) => (
              <li key={k} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px]">
                <StateLamp state={/alerting|firing/i.test(i.state) ? 'firing' : /pending/i.test(i.state) ? 'pending' : 'inactive'} />
                <span className="min-w-0 flex-1 break-all font-mono text-[12px] text-text">{Object.entries(i.labels).filter(([k2]) => !k2.startsWith('__') && k2 !== 'alertname' && k2 !== 'grafana_folder').map(([k2, x]) => `${k2}=${x}`).join(', ')}</span>
                {i.value && <span className="tnum text-text-dim">{Number(i.value).toFixed(2)}</span>}
                {i.activeAt && !i.activeAt.startsWith('0001') && <span className="text-text-faint">since {ago(i.activeAt)}</span>}
                {canOperate && i.labels.instance && <Link className="text-text-dim underline" href={`/alerts/silences?m=${encodeURIComponent(`alertname=${r.title}`)}&m=${encodeURIComponent(`instance=${i.labels.instance}`)}`}>silence</Link>}
              </li>
            ))}
          </ul>
        )}
      </Cab>

      {trial && (
        <Cab title="Trial mode" id="trial" tone="warn">
          <p className="mb-3 text-[14px] text-text-dim">
            It sends only to MONTRA until promoted{new Date(trial.until) < new Date() ? '. The trial period has ended: promote it, or keep it in trial.' : `, planned until ${when(trial.until)}.`} When live, it will send to <span className="text-text">{trial.restore.receiver ?? 'the routing tree'}</span>.
          </p>
          {deliveries.length ? (
            <ul className="mb-3 max-h-[240px] divide-y divide-line-soft overflow-auto rounded-[3px] bg-rail text-[13px]">
              {deliveries.map((d, k) => <li key={k} className="px-3 py-1.5"><span className="text-text-faint">{when(d.at)}</span> <span className={d.status === 'firing' ? 'text-alarm' : 'text-text-dim'}>{d.status}</span> <span className="text-text">{d.summary || d.labels.instance}</span></li>)}
            </ul>
          ) : <p className="mb-3 text-[13.5px] text-text-faint">Nothing would have been sent yet.</p>}
          {isAdmin && <TrialForm uid={uid} inTrial />}
        </Cab>
      )}

      <Cab title="Definition" id="def">
        <KV rows={[
          ['Folder / group', <>{v.folderTitle} / {r.ruleGroup} <span className="text-text-faint">(every {v.interval} s)</span></>],
          ['Query', <Code key="q">{String(r.data[0]?.model?.expr ?? '')}</Code>],
          ['Condition', form ? describeRule(form) : r.condition],
          ['Pending / keep firing', `${r.for} / ${r.keep_firing_for ?? '0s'}`],
          ['No data / on error', `${r.noDataState} / ${r.execErrState}`],
          ['Labels', <Tapes key="l" map={r.labels} skip={['montra_trial']} />],
          ['Summary', r.annotations?.summary ?? '—'],
          ['Description', r.annotations?.description ?? '—'],
          ['Runbook', r.annotations?.runbook_url ? <a className="underline" href={r.annotations.runbook_url}>{r.annotations.runbook_url}</a> : '—'],
          ['Uid', <code key="u" className="text-[12.5px]">{uid}</code>],
          ['Last saved', when(r.updated)],
          ['Editable in Grafana’s UI', r.provenance ? `No: locked (${r.provenance}), MONTRA only` : 'Yes'],
        ]} />
        {isAdmin && <div className="mt-4"><GroupInterval folderUID={r.folderUID} group={r.ruleGroup} interval={v.interval} /></div>}
      </Cab>

      <Cab title="Who hears about it" id="route">
        {routes.length ? (
          <ul className="space-y-1.5 text-[14px]">
            {routes.map((d, k) => (
              <li key={k}><span className="font-plate text-[15px] text-text">{d.receiver || '(nobody)'}</span> <span className="text-text-dim">via {d.path.join(' › ')}</span>
                {d.muteTimings.length > 0 && <span className="text-text-faint"> · muted during {d.muteTimings.join(', ')}</span>}</li>
            ))}
          </ul>
        ) : <p className="text-[14px] text-text-faint">The routing tree could not be read.</p>}
        <p className="mt-2 text-[12.5px] text-text-faint">{firing.length ? 'Worked out from the first firing instance’s labels.' : 'Worked out from the rule’s own labels; a real alert also carries its series labels (instance…), which can change the route.'} Try others under <Link className="underline" href="/alerts/routing">Routing</Link>.</p>
        {isAdmin && !trial && <div className="mt-4 border-t border-line-soft pt-4"><p className="mb-2 text-[14px] text-text-dim">Try a change safely: in trial it sends only to MONTRA.</p><TrialForm uid={uid} inTrial={false} /></div>}
      </Cab>

      <Cab title="State changes, last 7 days" id="hist">
        {history.length ? (
          <ul className="max-h-[320px] divide-y divide-line-soft overflow-auto rounded-[3px] bg-rail text-[13px]">
            {history.map((h, k) => (
              <li key={k} className="flex flex-wrap gap-x-3 px-3 py-1.5">
                <span className="tnum text-text-faint">{when(h.time)}</span>
                <span className="text-text-dim">{h.from} → <span className={/alerting/i.test(h.to) ? 'text-alarm' : 'text-text'}>{h.to}</span></span>
                <span className="min-w-0 flex-1 truncate text-text-faint" title={h.text}>{h.values ?? h.text}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-[14px] text-text-faint">No state changes recorded in the last 7 days.</p>}
      </Cab>

      <Cab title={`Versions (${versions.length})`} id="versions">
        {versions.length ? (
          <ul className="space-y-3">
            {versions.map((x, k) => (
              <li key={x.version} className="rounded-[3px] bg-rail px-3 py-2">
                <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
                  <span className="font-plate text-text">Version {x.version}</span>
                  <span className="text-text-faint">{when(x.updated)} by {x.updatedBy}</span>
                  {k === 0 ? <span className="tape">current</span> : isAdmin && <span className="ml-auto"><RestoreVersion uid={uid} version={x.version} /></span>}
                </div>
                {k > 0 && <details className="mt-2"><summary className="cursor-pointer text-[13px] text-text-dim">What differs from the current version</summary><Diff before={projection(x.rule)} after={projection(r)} /></details>}
              </li>
            ))}
          </ul>
        ) : <p className="text-[14px] text-text-faint">Grafana returned no versions.</p>}
      </Cab>

      {isAdmin && (
        <Cab title="Delete this rule" id="del">
          <p className="mb-3 text-[14px] text-text-dim">Whatever it watched becomes unwatched. Its last version is kept under Changes, where it can be put back; its state history stays in Grafana.</p>
          <DeleteRule uid={uid} title={r.title} baseHash={ruleHash(r)} />
        </Cab>
      )}
    </AlertingFrame>
  )
}

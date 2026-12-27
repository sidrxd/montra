import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Empty } from '@/components/dashboard/empty'
import { GhostSub } from '@/components/dashboard/skeleton'
import { AlertingFrame, AlertingSkeleton } from '@/components/alerting/frame'
import { Cab, StateLamp, ago } from '@/components/alerting/bits'
import { requireUser } from '@/lib/auth/dal'
import { configuredSources } from '@/lib/config'
import { listRules, noisiestRules, type RuleView } from '@/lib/alerting/rules'
import { listInstances, listSilences } from '@/lib/alerting/am'
import { trialOf } from '@/lib/alerting/trial'
import type { AlertInstance } from '@/lib/alerting/model'

export const metadata: Metadata = { title: 'Alerts' }

export default function Page() {
  return <Suspense fallback={<AlertingSkeleton current="overview" title="Alerts" sub={<GhostSub />} titles={['Firing now', 'Not watching', 'Noisiest rules, last 24 hours']} />}><Content /></Suspense>
}

const ruleUidOf = (a: AlertInstance) => a.labels.__alert_rule_uid__

async function Content() {
  const me = await requireUser()
  const sources = await configuredSources()
  const frame = { current: 'overview' as const, title: 'Alerts' }
  if (!sources.grafana) return <AlertingFrame {...frame}><Empty title="Grafana is not connected" body="Alerts come from Grafana. An admin can connect it under Settings, Connections, Grafana." /></AlertingFrame>
  let rules: RuleView[], instances: AlertInstance[], silences: Awaited<ReturnType<typeof listSilences>>
  try {
    ;[{ rules }, instances, silences] = await Promise.all([listRules(), listInstances(), listSilences()])
  } catch (e) {
    return <AlertingFrame {...frame}><Empty title="Grafana could not be read" body={e instanceof Error ? e.message : String(e)} /></AlertingFrame>
  }
  const byUid = new Map(rules.map((r) => [r.rule.uid, r]))
  const groups = new Map<string, { title: string; uid?: string; active: AlertInstance[]; silenced: AlertInstance[] }>()
  for (const a of instances) {
    const special = a.labels.alertname === 'DatasourceNoData' ? ' (no data)' : a.labels.alertname === 'DatasourceError' ? ' (query error)' : ''
    const key = (ruleUidOf(a) ?? a.labels.alertname) + special
    const name = (ruleUidOf(a) && byUid.get(ruleUidOf(a))?.rule.title) || a.labels.rulename || a.labels.alertname || key
    const g = groups.get(key) ?? { title: name + special, uid: ruleUidOf(a), active: [], silenced: [] }
    if (a.status.state === 'suppressed') g.silenced.push(a); else g.active.push(a)
    groups.set(key, g)
  }
  const firing = [...groups.values()].sort((a, b) => b.active.length - a.active.length || a.title.localeCompare(b.title))
  const activeCount = instances.filter((a) => a.status.state !== 'suppressed').length
  const silencedCount = instances.length - activeCount
  const notWatching = rules.filter((r) => ['paused', 'error', 'nodata'].includes(r.state.state))
  const trials = rules.filter((r) => trialOf(r.rule))
  const activeSilences = silences.filter((s) => s.status.state === 'active')
  const canOperate = me.role !== 'viewer'

  return (
    <AlertingFrame {...frame} sub={`${rules.length} rules. ${activeCount} alerts firing${silencedCount ? `, ${silencedCount} more silenced` : ''}. ${activeSilences.length} active silence(s).`}
      right={me.role === 'admin' ? <Link href="/alerts/rules/new" className="switch border-cabinet-edge bg-cabinet text-text">New rule</Link> : undefined}>
      <Cab title={`Firing now (${activeCount})`} id="firing" tone={activeCount ? 'alarm' : undefined}>
        {firing.length === 0 ? <p className="text-[14px] text-text-dim">Nothing is firing.</p> : (
          <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
            {firing.map((g) => {
              const hosts = [...new Set(g.active.map((a) => a.labels.instance).filter(Boolean))]
              const since = g.active.map((a) => a.startsAt).sort()[0]
              const r = g.uid ? byUid.get(g.uid) : undefined
              return (
                <li key={g.title + g.uid} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                  <StateLamp state={g.active.length ? 'firing' : 'inactive'} />
                  <span className="min-w-0 flex-1">
                    {g.uid ? <Link href={`/alerts/rules/${encodeURIComponent(g.uid)}`} className="font-plate text-[15px] text-text hover:underline">{g.title}</Link> : <span className="font-plate text-[15px] text-text">{g.title}</span>}
                    <span className="block truncate text-[13px] text-text-dim">{hosts.slice(0, 6).join(', ')}{hosts.length > 6 ? ` and ${hosts.length - 6} more` : ''}</span>
                  </span>
                  <span className="tnum text-[14px] text-text">{g.active.length}</span>
                  {g.silenced.length > 0 && <span className="tape">{g.silenced.length} silenced</span>}
                  {r?.rule.labels?.severity && <span className="tape">{r.rule.labels.severity}</span>}
                  {since && <span className="text-[12.5px] text-text-faint">since {ago(since)}</span>}
                  {canOperate && <Link className="switch h-8" href={`/alerts/silences?m=${encodeURIComponent(`alertname=${g.title}`)}`}>Silence</Link>}
                </li>
              )
            })}
          </ul>
        )}
      </Cab>

      <Cab title={`Not watching (${notWatching.length})`} id="blind" tone={notWatching.length ? 'warn' : undefined}>
        <p className="mb-3 text-[13.5px] text-text-dim">Paused rules evaluate nothing; rules in error or without data cannot see. None of these is “all clear”.</p>
        {notWatching.length === 0 ? <p className="text-[14px] text-text-faint">Every rule is evaluating.</p> : (
          <ul className="divide-y divide-line-soft rounded-[3px] bg-rail text-[14px]">
            {notWatching.map((r) => (
              <li key={r.rule.uid} className="flex flex-wrap items-center gap-x-3 px-3 py-2">
                <StateLamp state={r.state.state} />
                <Link href={`/alerts/rules/${encodeURIComponent(r.rule.uid)}`} className="text-text hover:underline">{r.rule.title}</Link>
                <span className="text-text-faint">{r.state.state === 'paused' ? 'paused' : r.state.state === 'nodata' ? 'no data' : `error: ${r.state.error ?? ''}`}</span>
              </li>
            ))}
          </ul>
        )}
      </Cab>

      {trials.length > 0 && (
        <Cab title={`In trial (${trials.length})`} id="trials">
          <ul className="space-y-1 text-[14px]">
            {trials.map((r) => <li key={r.rule.uid}><Link className="text-text underline" href={`/alerts/rules/${encodeURIComponent(r.rule.uid)}`}>{r.rule.title}</Link> <span className="text-text-faint">until {trialOf(r.rule)?.until.slice(0, 16).replace('T', ' ')} UTC</span></li>)}
          </ul>
        </Cab>
      )}

      <Suspense fallback={<Cab title="Noisiest rules, last 24 hours" id="noisy"><p className="text-[14px] text-text-faint">Counting state changes…</p></Cab>}>
        <Noisy rules={rules} />
      </Suspense>
    </AlertingFrame>
  )
}

/** State changes per rule over 24 h (Grafana keeps them per rule), cached for 10 minutes. */
async function Noisy({ rules }: { rules: RuleView[] }) {
  const rows = await noisiestRules(rules)
  const top = rows.filter((r) => r.changes > 0).slice(0, 12)
  return (
    <Cab title="Noisiest rules, last 24 hours" id="noisy">
      {top.length === 0 ? <p className="text-[14px] text-text-faint">No state changes in the last 24 hours.</p> : (
        <table className="w-full text-[14px]">
          <thead><tr className="text-left text-[13px] text-text-faint"><th className="pb-1 font-normal">Rule</th><th className="pb-1 text-right font-normal">Times it started firing</th><th className="pb-1 text-right font-normal">State changes</th></tr></thead>
          <tbody>{top.map((r) => (
            <tr key={r.uid} className="border-t border-line-soft">
              <td className="py-1.5"><Link className="text-text hover:underline" href={`/alerts/rules/${encodeURIComponent(r.uid)}`}>{r.title}</Link></td>
              <td className="tnum py-1.5 text-right text-text">{r.fired}</td>
              <td className="tnum py-1.5 text-right text-text-dim">{r.changes}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <p className="mt-2 text-[12.5px] text-text-faint">Counted from Grafana’s state history, refreshed every 10 minutes. A rule that flips often is usually a threshold or a pending time worth revisiting.</p>
    </Cab>
  )
}

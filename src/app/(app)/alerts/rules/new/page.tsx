import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT, crumb } from '@/components/alerting/frame'
import { RuleEditor } from '@/components/alerting/rule-editor'
import { Cab } from '@/components/alerting/bits'
import { requireUser } from '@/lib/auth/dal'
import { getConfig } from '@/lib/config'
import { query } from '@/lib/grafana'
import { listRules } from '@/lib/alerting/rules'
import { listContactPoints } from '@/lib/alerting/notify'
import { STARTERS, starterExpr } from '@/lib/alerting/starters'
import { TRIAL_RECEIVER } from '@/lib/alerting/trial'
import type { RuleForm } from '@/lib/alerting/model'

export const metadata: Metadata = { title: 'New rule' }
type Search = Promise<Record<string, string | string[] | undefined>>

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<AlertingSkeleton current="rules" title="New rule" crumbs={[ALERTS_ROOT, crumb('rules')]} n={2} />}><Content searchParams={searchParams} /></Suspense>
}

const list = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? v.split(',') : []).map((x) => x.trim()).filter(Boolean)

async function Content({ searchParams }: { searchParams: Search }) {
  const me = await requireUser()
  const frame = { current: 'rules' as const, crumbs: [ALERTS_ROOT, crumb('rules')], title: 'New rule' }
  if (me.role !== 'admin') return <AlertingFrame {...frame}><Empty title="Only an admin can create rules" body="Operators can pause and silence alerts." /></AlertingFrame>
  const q = await searchParams
  const starterId = typeof q.starter === 'string' ? q.starter : ''
  const hosts = list(q.hosts)
  const starter = STARTERS.find((s) => s.id === starterId)

  if (!starterId) {
    let instances: string[] = []
    try {
      instances = (await query('group by (instance) (node_uname_info)')).map((r) => r.metric.instance).filter(Boolean).sort()
    } catch { instances = [] }
    return (
      <AlertingFrame {...frame} sub="Start from a starter: each already has the right no-data behaviour and a message. Pick the hosts it covers, or leave none for every host.">
        <form method="get" className="space-y-5">
          <Cab title="1. What to alert on" id="starter">
            <div className="grid gap-2 sm:grid-cols-2">
              {STARTERS.map((s, i) => (
                <label key={s.id} className="flex cursor-pointer items-start gap-3 rounded-[3px] bg-rail px-3 py-2.5 hover:bg-face-hi">
                  <input type="radio" name="starter" value={s.id} defaultChecked={i === 0} className="mt-1" />
                  <span><span className="font-plate block text-[15px] text-text">{s.title}</span><span className="text-[13px] text-text-dim">{s.blurb}</span></span>
                </label>
              ))}
              <label className="flex cursor-pointer items-start gap-3 rounded-[3px] bg-rail px-3 py-2.5 hover:bg-face-hi">
                <input type="radio" name="starter" value="blank" className="mt-1" />
                <span><span className="font-plate block text-[15px] text-text">Blank rule</span><span className="text-[13px] text-text-dim">Write the query yourself.</span></span>
              </label>
            </div>
          </Cab>
          <Cab title="2. Which hosts" id="hosts">
            {instances.length ? (
              <div className="grid max-h-[320px] gap-x-4 gap-y-1 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
                {instances.map((h) => (
                  <label key={h} className="flex items-center gap-2 text-[13.5px] text-text-dim"><input type="checkbox" name="hosts" value={h} defaultChecked={hosts.includes(h)} /> <span className="truncate">{h}</span></label>
                ))}
              </div>
            ) : <p className="text-[14px] text-text-faint">The host list could not be read from the metrics; the rule will cover every host.</p>}
            <p className="mt-3 text-[12.5px] text-text-faint">None ticked means every host, including ones added later. Names are as the metrics report them (the instance label).</p>
          </Cab>
          <button type="submit" className="switch border-cabinet-edge bg-cabinet text-text">Continue to the rule</button>
        </form>
      </AlertingFrame>
    )
  }

  const [{ folders, groups }, cps, cfg] = await Promise.all([listRules(), listContactPoints(), getConfig()])
  const ds = cfg.grafana.metricsDatasourceUid.value
  const scope = hosts.length ? ` on ${hosts.length === 1 ? hosts[0] : `${hosts.length} hosts`}` : ''
  const initial: RuleForm = {
    title: starter ? `${starter.title}${scope}` : '',
    folderUID: folders.find((f) => f.title === 'Infrastructure')?.uid ?? folders[0]?.uid ?? '',
    ruleGroup: '',
    datasourceUid: ds,
    expr: starter ? starterExpr(starter, hosts) : '',
    window: 600,
    instant: true,
    reducer: 'last',
    op: starter?.op ?? 'gt',
    threshold: starter?.threshold ?? 0,
    for: starter?.for ?? '5m',
    keepFiringFor: '0s',
    noDataState: starter?.noDataState ?? 'NoData',
    execErrState: 'Error',
    labels: { severity: starter?.severity ?? 'minor' },
    annotations: { summary: starter?.summary ?? '', description: starter?.description ?? '' },
    route: { mode: 'tree' },
    paused: false,
  }
  return (
    <AlertingFrame {...frame} sub={<>{starter ? `Starter: ${starter.title}.` : 'Blank rule.'} <Link className="underline" href="/alerts/rules/new">Choose another</Link>. New rules start in trial by default, so the first day sends only to MONTRA.</>}>
      <RuleEditor initial={initial} isNew folders={folders} groups={groups} receivers={cps.map((c) => c.name).filter((n) => n !== TRIAL_RECEIVER)} noDataWhy={starter?.noDataWhy} />
    </AlertingFrame>
  )
}

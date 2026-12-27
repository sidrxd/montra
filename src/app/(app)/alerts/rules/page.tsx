import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT } from '@/components/alerting/frame'
import { RulesList, type RuleRow } from '@/components/alerting/rules-list'
import { Outcome } from '@/components/auth/form-bits'
import { requireUser } from '@/lib/auth/dal'
import { listRules } from '@/lib/alerting/rules'
import { listContactPoints } from '@/lib/alerting/notify'
import { trialOf } from '@/lib/alerting/trial'
import { SEVERITIES } from '@/lib/alerting/model'

export const metadata: Metadata = { title: 'Alert rules' }

const SUB = 'Every Grafana alert rule. Open one to see what it watches, where it sends, its history and its earlier versions.'
type Search = Promise<Record<string, string | string[] | undefined>>

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<AlertingSkeleton current="rules" title="Rules" crumbs={[ALERTS_ROOT]} wide rows={14} sub={SUB} />}><Content searchParams={searchParams} /></Suspense>
}

async function Content({ searchParams }: { searchParams: Search }) {
  const me = await requireUser()
  const { deleted } = await searchParams
  const frame = { current: 'rules' as const, title: 'Rules', crumbs: [ALERTS_ROOT], wide: true }
  let data
  try {
    const [r, cps] = await Promise.all([listRules(), listContactPoints()])
    data = { ...r, receivers: cps.map((c) => c.name) }
  } catch (e) {
    return <AlertingFrame {...frame}><Empty title="Grafana could not be read" body={e instanceof Error ? e.message : String(e)} /></AlertingFrame>
  }
  const rows: RuleRow[] = data.rules.map((v) => ({
    uid: v.rule.uid,
    title: v.rule.title,
    folder: v.folderTitle,
    group: v.rule.ruleGroup,
    state: v.state.state,
    severity: v.rule.labels?.severity ?? '',
    receiver: v.rule.notification_settings?.receiver ?? 'Routing tree',
    firing: v.state.instances.filter((i) => /alerting|firing/i.test(i.state)).length,
    error: v.state.error ?? null,
    trial: Boolean(trialOf(v.rule)),
    builder: v.builder,
    evaluationMs: v.state.evaluationMs ?? null,
  }))
  const paused = rows.filter((r) => r.state === 'paused').length
  const offScale = rows.filter((r) => !(SEVERITIES as readonly string[]).includes(r.severity)).length
  const isAdmin = me.role === 'admin'
  return (
    <AlertingFrame
      {...frame}
      sub={SUB}
      right={isAdmin ? <Link href="/alerts/rules/new" className="switch border-cabinet-edge bg-cabinet text-text"><Plus className="size-4" aria-hidden /> New rule</Link> : undefined}
    >
      {typeof deleted === 'string' && <Outcome ok={`Rule “${deleted}” deleted. Its last version is kept under Changes, where it can be put back.`} />}
      {(paused > 0 || offScale > 0) && (
        <div className="cabinet flex items-start gap-3 rounded-[4px] px-4 py-3">
          <span className="led hatch mt-[6px]" aria-hidden />
          <p className="max-w-[90ch] text-[14px] leading-relaxed text-text-dim">
            {paused > 0 && <><span className="font-medium text-text">{paused} paused</span>: they evaluate nothing, so quiet does not mean healthy. </>}
            {offScale > 0 && <><span className="font-medium text-text">{offScale} use a severity outside critical / major / minor / info.</span> Select them and use “Set severity → Normalize” to fix all at once.</>}
          </p>
        </div>
      )}
      <RulesList rows={rows} receivers={data.receivers} canBulk={me.role !== 'viewer'} admin={isAdmin} />
    </AlertingFrame>
  )
}

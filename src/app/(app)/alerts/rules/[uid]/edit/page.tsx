import { Suspense } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT, crumb } from '@/components/alerting/frame'
import { RuleEditor } from '@/components/alerting/rule-editor'
import { Code } from '@/components/alerting/bits'
import { requireUser } from '@/lib/auth/dal'
import { listRules, ruleHash } from '@/lib/alerting/rules'
import { listContactPoints } from '@/lib/alerting/notify'
import { fitsBuilder, toForm } from '@/lib/alerting/model'
import { TRIAL_RECEIVER } from '@/lib/alerting/trial'

export const metadata: Metadata = { title: 'Edit rule' }
type Params = Promise<{ uid: string }>

export default function Page({ params }: { params: Params }) {
  return <Suspense fallback={<AlertingSkeleton current="rules" title="Edit rule" crumbs={[ALERTS_ROOT, crumb('rules')]} n={3} />}><Content params={params} /></Suspense>
}

async function Content({ params }: { params: Params }) {
  const me = await requireUser()
  const uid = decodeURIComponent((await params).uid)
  const frame = { current: 'rules' as const, crumbs: [ALERTS_ROOT, crumb('rules')] }
  if (me.role !== 'admin') return <AlertingFrame {...frame} title="Edit rule"><Empty title="Only an admin can edit rules" body="Operators can pause and silence; ask an admin to change the rule itself." /></AlertingFrame>
  let data
  try {
    data = await Promise.all([listRules(), listContactPoints()])
  } catch {
    return <AlertingFrame {...frame} title="Edit rule"><Empty title="Grafana could not be read" body="Grafana did not answer, so this page has nothing to show. Nothing was changed. Reload in a moment; if it keeps failing, check Settings › Connections › Grafana." /></AlertingFrame>
  }
  const [{ rules, folders, groups }, cps] = data
  const v = rules.find((x) => x.rule.uid === uid)
  if (!v) notFound()
  const crumbs = [...frame.crumbs, { href: `/alerts/rules/${encodeURIComponent(uid)}`, label: v.rule.title }]
  if (!fitsBuilder(v.rule)) {
    return <AlertingFrame {...frame} crumbs={crumbs} title={`Edit: ${v.rule.title}`}>
      <Empty title="This rule has a shape the editor does not cover" body="It is not query → reduce → threshold. Its definition is below; change it in Grafana or re-create it here from a starter." />
      <Code>{JSON.stringify(v.rule, null, 2)}</Code>
    </AlertingFrame>
  }
  return (
    <AlertingFrame {...frame} crumbs={crumbs} title={`Edit: ${v.rule.title}`} sub="Change what you need; everything you do not touch is kept exactly as it is in Grafana.">
      <RuleEditor initial={toForm(v.rule)} baseHash={ruleHash(v.rule)} isNew={false} folders={folders} groups={groups}
        receivers={cps.map((c) => c.name).filter((n) => n !== TRIAL_RECEIVER)} />
    </AlertingFrame>
  )
}

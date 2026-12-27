import { Suspense } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Empty } from '@/components/dashboard/empty'
import { ChecksFrame, ChecksSkeleton, CHECKS_ROOT } from '@/components/checks/frame'
import { CheckForm } from '@/components/checks/check-form'
import { Cab } from '@/components/alerting/bits'
import { requireUser } from '@/lib/auth/dal'
import { templateFor, templateInfo } from '@/lib/checks/catalog'
import { getCheck } from '@/lib/checks/store'

export const metadata: Metadata = { title: 'Edit check' }
type Params = Promise<{ id: string }>

export default function Page({ params }: { params: Params }) {
  return <Suspense fallback={<ChecksSkeleton current={null} title="Edit check" crumbs={[CHECKS_ROOT]} n={1} />}><Content params={params} /></Suspense>
}

async function Content({ params }: { params: Params }) {
  const me = await requireUser()
  const d = getCheck((await params).id)
  if (!d) notFound()
  const crumbs = [CHECKS_ROOT, { href: `/third-parties/${d.id}`, label: d.name }]
  if (me.role !== 'admin') return <ChecksFrame current={null} title="Edit check" crumbs={crumbs}><Empty title="Only an admin can edit checks" body="Operators can run a check now, and pause or resume it." /></ChecksFrame>
  const t = templateFor(d.template)
  if (!t) return <ChecksFrame current={null} title="Edit check" crumbs={crumbs}><Empty title="This kind of check is no longer in the catalog" body={`It was ${d.template}. Delete it and add a current one.`} /></ChecksFrame>
  return (
    <ChecksFrame current={null} title={`Edit: ${d.name}`} crumbs={crumbs} sub="Secret fields stay as they are unless you type a new value.">
      <Cab>
        <CheckForm t={templateInfo(t)} initial={{ id: d.id, name: d.name, products: d.products, values: d.values, secretsSet: Object.keys(d.secrets), schedule: d.schedule, enabled: d.enabled, notify: d.notify, costAccepted: d.costAccepted }} />
      </Cab>
    </ChecksFrame>
  )
}
